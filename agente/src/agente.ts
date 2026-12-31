// O agente de cada computador: junta a troca local, a leitura de uso, o cofre, a posse, a nuvem, o registro de uso
// das transcrições e a ponte com o mod.
//
// Com nuvem: a cada busca (5 s) chama `agente_ola`, aplica a atribuição que a nuvem decidiu, roda os comandos do
// painel e mantém as posses. Sem internet, mantém a conta atual e segue tentando.
// Sem nuvem (`--sem-nuvem`): decide sozinho, com as regras do roteador (limiar, limite ou rodízio).
// Modo sombra: lê e decide, mas não grava credencial, não pega posse e não responde comando; registra o que faria.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ApiContas } from "./anthropic.js";
import type { Cli } from "./claudecli.js";
import { ClaudeJson } from "./claudejson.js";
import { tocarSom } from "./som.js";
import { pedirConfirmacao } from "./confirmar.js";
import { executorReal, type Executor } from "./util/executor.js";
import { agyInstalado } from "./agycli.js";
import { novoTrocadorAgy, pecasAgy } from "./montagem-agy.js";
import { CICLO_S, COMANDO_VALIDO_S, FATOR_LEITURA_SOMBRA, FILA_VALIDA_OPENBOT_S, FILA_VALIDA_S, OPENBOT_APOS_TROCA_S, OPENBOT_INTERVALO_S, LEITURA_VALIDA_S, LER_ATIVA_PERTO_S, LER_ATIVA_S, LER_ESTACIONADA_AVISO_S, LER_ESTACIONADA_S, MEDIDA_FRESCA_S, POSSE_S, VERSAO, VENCIDO_EM_S, type Caminhos, type Sistema } from "./config.js";
import { expiraEm, hashToken, temRenovacao } from "./credenciais/blob.js";
import { lerPasta, PRINCIPAL } from "./credenciais/tipos.js";
import { CredenciaisSombra } from "./credenciais/sombra.js";
import { CredenciaisGuardadas, GuardaDoLogin } from "./guardado.js";
import type { Credenciais } from "./credenciais/tipos.js";
import { agendarRodizio, aplicarVistaDoProvedor, candidata, decidir, esgotada, gatilhoDeTroca, horasDoAproveitar, pctEfetivo, sorteioReal, vistaDoProvedor } from "./decisao.js";
import { folgaAbaixo, GATILHO_CRITICAS_PADRAO, gatilhoValido, lembrarCritica, marcarCritica, sessaoCritica, sessaoValida, situacaoCriticas } from "./criticas.js";
import { esperaPorPrioridade, gatilhoPrioridade, Prioridades } from "./prioridade.js";
import { PrazoDoLogin } from "./prazo-do-login.js";
import { UsoDaNuvem } from "./uso-da-nuvem.js";
import { carregarEstadoDoAgente, provedorDe, salvarCopiaBoa, salvarEstado, type ContaLocal, type EstadoLocal, type ItemFila, type Modo, type Recuperacao, type UltimaAtualizacaoAssistente } from "./estado.js";
import { idiomaAtual, t, t as t_ } from "./i18n.js";
import { aplicarAutoUpdater, ASSISTENTE_CONFERIR_S, autoDesligado, erroDoUpdate, modoAssistente, type ModoAssistente } from "./assistente.js";
import { conferirCodigo, entregarChave, impressaoDaChave, LIGACAO_DUPLA } from "./ligar.js";
import { Logins, EMAIL_VALIDO, type Bloqueio, type Login } from "./logins.js";
import { LoginRecusado, LoginsAgy, type LoginAgy } from "./logins-agy.js";
import { importarContasAgy } from "./importar-agy.js";
import { ARQUIVO_TOKEN_AGY } from "./credenciais/agy.js";
import type { Blob } from "./credenciais/blob.js";
import { ErroNuvem, LOGIN_BARRADO, LOGIN_RECUSADO, TIPOS_EVENTO_NUVEM, type Atribuicao, type ComandoNuvem, type JanelaNuvem, type Nuvem, type PedidoLigacao, type PontoNuvem } from "./nuvem/tipos.js";
import { CopiaNaoConferida, PosseCofre } from "./posse.js";
import { chaveDaPonte, criarPonte, type ConsultaAtiva, type Resposta } from "./ponte.js";
import { Contador } from "./registro/contador.js";
import { ContadorOutros, locaisOutros } from "./registro/outros.js";
import { Pastas, pastaNaNuvem, relativaAPessoal } from "./registro/pasta.js";
import { ERRO_LOGIN_MORTO, ERRO_LOGIN_VENCIDO, RECUO_RENOVAR_S, rotinaValida, Trocador } from "./troca.js";
import { ForaDoPrazo, noPrazo } from "./util/prazo.js";
import { isoParaEpoch, epochParaIso, type Relogio } from "./util/tempo.js";
import type { Log } from "./util/log.js";
import type { Guarda } from "./cofre/guarda.js";
import { SEGREDO_COFRE } from "./cofre/guarda.js";
import type { Server } from "node:http";
import {
  acharInstalador,
  ATUALIZACAO_VALIDA_S,
  naMadrugada,
  CONFERIR_AGORA_S,
  CONFERIR_VERSAO_S,
  escolherVersao,
  extrairTarGz,
  faltamNaNuvem,
  lerPedido,
  migracoesDoPacote,
  resumosDoPacote,
  modoAtualizar,
  rodarSeparado,
  TAREFA_ATUALIZAR,
  textoPrecisaNuvem,
  TRAVA_CONFERIR_S,
  ultimaLinha,
  VERSAO_VALIDA,
  type AtualizacaoPendente,
  type FonteVersoes,
  type MigracoesDaNuvem,
  type ModoAtualizar,
} from "./atualizar.js";
import { compararVersao, loginNoGerenciadorDoWindows, type Conferencia } from "./doctor.js";
import { TREINO_S, treinoQuebrou } from "./treino.js";
import { PROCURAR_COM_ACHADO_S, PROCURAR_S, registrosQuebraram } from "./registros.js";
import { GravadorBarra, retratoDaBarra, type FonteRetrato } from "./barra.js";
import { abrirTokens, completaLigada, PUBLICA_DESDE, pendenteDaPublicacao, semSegredos } from "./completa.js";
import { gravarAtomico, gravarJson, lerJson } from "./util/arquivos.js";
import { aplicarResumo, contaGrande, janelaDaConta, RESUMO_MAXIMO, RESUMO_MINIMO } from "./resumo.js";
import { inicioDoProcesso, parouNoErro, processoVivo, ultimoPedido } from "./sessaoviva.js";
import { Trilhas, type AgentePasta, type DestinoRetomada } from "./trilhas.js";
import { lerIgnorar, OPENBOT_CODIGOS, pedidoDoTexto, type AgenteOpenBot, type OpenBot } from "./openbot.js";
import { aplicarModelo } from "./modelo.js";
import { ESPERA_MAXIMA_S, esperarMemoria, TETO_ESPERA_PCT, trocaPodeEsperar, type Memoria } from "./memoria.js";

export interface Dependencias {
  c: Caminhos;
  sistema: Sistema;
  cred: Credenciais;
  api: ApiContas;
  cli: Cli;
  relogio: Relogio;
  log: Log;
  guarda: Guarda;
  nuvem: Nuvem | null;
  sombra: boolean;
  porta: number;
  sorteio?: (xs: string[]) => string;
  aleatorio?: () => number;
  diagnostico?: () => Promise<Record<string, unknown>>;
  /**
   * O conserto do Corrigir do painel (a lista fechada de conserto.ts, rodando dentro do agente). Devolve o diagnóstico
   * de depois, no formato do `diagnostico`, com o resultado de cada problema, e o resumo para o evento.
   */
  consertar?: () => Promise<{ diagnostico: Record<string, unknown>; resumo: string; corrigidos?: number; naoDeu?: number }>;
  /** Para tocar o som da troca (sem ele, não toca). */
  exec?: Executor;
  /**
   * O agy está neste computador? (0.25.0) A busca diz à nuvem, que só dá conta do agy a quem o roda, e sem ele nada
   * do agy é aplicado aqui. Sem isto: procura o programa (`agyInstalado`).
   */
  temAgy?: () => boolean;
  /** As versões publicadas e o pacote de cada uma (o GitHub oficial; os testes trocam). Sem isto, não se atualiza. */
  versoes?: FonteVersoes;
  /** O Node que roda o instalador da versão nova (o mesmo do agente). */
  node?: string;
  /** O ambiente do instalador da versão nova: sem segredo nem token (sem token, só este computador é atualizado). */
  ambienteDoInstalador?: NodeJS.ProcessEnv;
  /** O projeto do Supabase desta instalação (do endereço da nuvem): a publicação das funções e do painel precisa dele. */
  refNuvem?: string | null;
  /**
   * A memória do computador agora (memoria.ts): a troca automática espera sobrar memória para a leva de processos que
   * ela abre nos editores. Sem isto (ou com REVEZA_TROCA_ESPERA_MEMORIA=0), a troca não espera.
   */
  memoria?: () => Promise<Memoria | null>;
  /**
   * O OpenBot deste computador (openbot.ts): conversa de agente dele cortada pelo limite continua pelo próprio OpenBot.
   * Sem isto, ela não é retomada (o Reveza não abre cópia da conversa de outro programa).
   */
  openbot?: OpenBot | null;
  /** O treino de troca (treino.ts, 0.24.0): uma vez por dia num momento calmo. Sem isto, não treina. */
  treino?: () => Promise<Conferencia>;
  /** A busca de segredo nos registros deste computador (registros.ts, 0.34.7). Sem isto, não procura. */
  registros?: () => Promise<Conferencia>;
  /** O retrato da barra do Mac (barra.ts, 0.24.0): o arquivo em que o ciclo grava. Sem isto (e no modo sombra), não grava. */
  barra?: string;
}

/** A publicação das funções e do painel que não terminou nisso é dada como falha. */
export const PUBLICACAO_VALIDA_MS = 40 * 60_000;
/** O instalador sai com este código quando outra publicação segue viva neste computador (travarPublicacao): esperar. */
export const PUBLICACAO_OCUPADA = 75;

const ACOES = new Set([
  "conectar", "entrar_de_novo", "cancelar_login", "codigo_login", "atualizar", "diagnostico", "retomar_sessao", "ligar",
  "conectar_agy", "entrar_de_novo_agy", "cancelar_login_agy", "codigo_login_agy", "entrar_proprio",
]);

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O registro da atualização em andamento, com o que o agente já contou dela. */
type Pendente = AtualizacaoPendente & {
  sozinho?: boolean;
  /** O jeito da atualização sozinha (de madrugada ou assim que saiu), para os textos. */
  modo?: ModoAtualizar;
  relatado?: boolean;
  fim?: "concluida" | "falhou";
  motivo?: string;
  nuvemAvisada?: boolean;
};

/** Quanto a conta que a nuvem mandou pode levar para chegar à principal antes de o doctor acusar falha. */
export const ESPERA_CONTA_S = 120;
/** A barra do OpenBot que falha é lida de novo em 30 s só nos primeiros 10 min (0.22.0, revisão 2); depois, em 5 min. */
export const BARRA_DEPRESSA_MS = 600_000;
/** O assistente saiu da conta em uso: a busca a repõe sozinha, no máximo uma vez neste intervalo por conta. */
export const REPOR_CONTA_S = 600;
/** Episódio sem momento calmo que passa disto vai ao registro, com o motivo. */
export const CALMA_AVISO_S = 600;
/** A atualização sozinha esperando a calma por mais que isto vira evento na nuvem (fica nos eventos do computador). */
export const CALMA_EVENTO_S = 6 * 3600;
/** Entre duas passagens pelo portão da calma, lacuna maior que isto não soma na espera (fora da janela, agente parado). */
export const CALMA_LACUNA_S = 300;
/** Leitura de uso que deu certo dentro deste intervalo prova que o login da conta funciona. */
export const LOGIN_PROVADO_S = 1800;
/** Quanto a busca de segredo nos registros espera depois de o agente subir: antes vêm as contas e a nuvem. */
export const REGISTROS_DEPOIS_DE_SUBIR_S = 120;
/** Quanto o Rodar agora e o Corrigir esperam por ela (a de uma pasta comum leva menos de 1 s). */
export const REGISTROS_ESPERA_MS = 5000;

/**
 * Dois pedidos de computador novo ao mesmo tempo: todos são recusados (falha fechada). Quem escreve direto no banco
 * pode ler a chave pública do pedido verdadeiro e tentar um pedido dele junto; com um pareamento por vez, o forjado
 * derruba os dois em vez de ser liberado (revisão de segurança de 11/10/2026).
 */
export { LIGACAO_DUPLA };

/** O pedido de ligação pelo painel (frase cifrada para o navegador) saiu na 0.2.0. */
export const LIGAR_PELO_PAINEL_SAIU =
  "o pedido de ligação pelo painel saiu na 0.2.0: atualize o painel; o código aparece no computador novo e é digitado neste";

/** A versão nova que a trava de compatibilidade recusou: a nuvem ainda não tem as migrações que ela traz. */
export interface TravaNuvem {
  para: string;
  /** As migrações que vieram no pacote da versão nova. */
  precisa: string[];
  /** O resumo de cada uma (resumosDoPacote). */
  resumos: Record<string, string[]>;
  /** As que faltam na nuvem (null: a nuvem não disse quais, por ser de antes da 0.2.1 ou não ter o registro). */
  faltam: string[] | null;
  conferidaEm: number;
}

/** O resultado de pedir para atualizar o programa (o painel, ou o sozinho). */
export type ResultadoAtualizar =
  | { ok: true; de: string; para: string }
  | { ok: false; status: number; erro: string; precisaNuvem?: { para: string; faltam: string[] | null } };

/** Até 3 tentativas de digitar o código na janela; na terceira errada, o pedido é recusado. */
export const TENTATIVAS_CODIGO = 3;

/** O mesmo erro do log sobe ao painel no máximo a cada 30 min, e no máximo 10 erros por hora. */
export const ERRO_DO_LOG_REPETIDO_S = 1800;
export const ERROS_DO_LOG_POR_HORA = 10;

/**
 * A conta que a nuvem mandou e não entra vira alerta depois de 5 min e 3 tentativas (um por sequência): o agente grava
 * um erro com o motivo troca_falhou e os ids das contas, e a nuvem escreve e manda o alerta pelos canais (0023).
 */
export const TROCA_FALHOU_APOS_S = 300;
export const TROCA_FALHOU_TENTATIVAS = 3;

/** De quanto em quanto tempo o agente confere as contas removidas pelo painel (0.12.0). */
export const REMOVIDAS_S = 300;
/** A faxina da partida que caiu por rede tenta de novo depois disto. */
export const FAXINA_DE_NOVO_S = 30;
/** Depois disto a passada da faxina não começa outra conta: ela roda dentro da busca, e a nuvem lenta seguraria a conta em uso. */
export const FAXINA_PASSADA_S = 10;
/** Depois disto a faxina desiste: a posse de antes da partida já venceu na nuvem (o prazo máximo dela é este). */
export const FAXINA_ATE_S = 600;
/** A conta que saiu de uso volta ao cofre depois da conferência da troca (5 s, até 3 refeitas). */
export const SAIR_DEPOIS_S = 20;
/** Uma leitura do ciclo que passa disto (tempo acordado) é largada. Acima do prazo da posse curta, que cuida da conta. */
export const LEITURA_PRESA_S = 1200;

export class Agente {
  estado: EstadoLocal;
  trocador: Trocador;
  /** O segundo Trocador, o do agy (v2): mesmo estado, ativa e relógios próprios (estado.ts), peças dele. */
  trocadorAgy: Trocador;
  contador: Contador;
  /** O uso da OpenAI (Codex) e do Gemini (Antigravity) deste computador (0.30.0). */
  outros: ContadorOutros;
  /** Até quando não mandar o uso dos outros: a nuvem de antes da 0074 não tem a função (segundos). */
  private semOutrosAte = 0;
  logins: Logins;
  /** Os logins do agy pelo painel (v4, logins-agy.ts): um por vez, com a foto/restauração do token ativo. */
  loginsAgy: LoginsAgy;
  posse: PosseCofre | null = null;
  /** O login guardado com o agente (0.32.0, guardado.ts); null só no modo sombra. */
  loginGuardado: GuardaDoLogin | null = null;
  /** A posse das contas do agy (v3): a mesma PosseCofre, sobre o Trocador e as credenciais dele. */
  posseAgy: PosseCofre | null = null;
  cred: Credenciais;
  cj: ClaudeJson;
  chave: Buffer | null = null;
  online: boolean | null = null;
  /** Por que este computador não entrou na nuvem que está no ar (0.34.6): ela mandou esperar, e ele volta sozinho, ou o recusou. */
  semEntrar: "barrado" | "recusado" | null = null;
  ultimaFalhaNuvem: string | null = null;
  ponte: Server | null = null;
  private parado = false;
  private emCiclo = false;
  private emBusca = false;
  private emRegistro = false;
  private aviso: string | null = null;
  private semLivre: string | null = null;
  /** A conta em uso cuja posse a nuvem não deu, já avisada: outra vez que ela falte é outro aviso (0.33.8). */
  private semPosse: string | null = null;
  /** Os episódios de aviso/sem-livre do ciclo do agy, separados dos do Claude (o texto não se mistura). */
  private avisoAgy: string | null = null;
  private semLivreAgy: string | null = null;
  /** A conta em uso do agy cuja posse a nuvem não deu, já avisada. Um aviso não apaga o do outro (0.33.6). */
  private semPosseAgy: string | null = null;
  /** Por rotina (REVEZA_ROTINA), as sessões que o agente já viu e quando viu cada uma pela primeira vez. */
  private rotinas = new Map<string, Map<string, number>>();
  /** A continuação ao OpenBot que está saindo agora, e quando saiu a última (uma por vez, espaçadas). */
  private openbotEmVoo: string | null = null;
  /** A lista de agentes do OpenBot já enviada à nuvem (0.17.0) e quando: manda de novo quando muda ou a cada hora. */
  private agentesEnviados = "";
  private agentesEnviadosEm = 0;
  private agentesTentadoEm = -Infinity;
  /** As pastas da barra do OpenBot enviadas à nuvem (0.22.0), como os agentes. */
  private secoesEnviadas = "";
  private secoesEnviadasEm = 0;
  private secoesTentadoEm = -Infinity;
  private agentesLidosEm = -Infinity;
  private agentesLista: AgenteOpenBot[] = [];
  /** A última leitura dos agentes do OpenBot falhou: vale a lista anterior. */
  private agentesFalhou = false;
  private pastasDosAgentes: string[] = [];
  private openbotUltima = 0;
  private pastasEm = 0;
  private comandosVistos = new Set<number>();
  private usoEnviado = "";
  private usoEnviadoEm = 0;
  private historicoEnviado = new Map<string, number>();
  private diagnosticoEm = 0;
  /**
   * O diagnóstico que um comando do painel acabou de rodar (Rodar agora ou Corrigir): vai no próximo agente_ola, para o
   * guardado na nuvem (que o cartão do computador mostra) ficar igual ao que o painel acabou de ver.
   */
  private diagnosticoParaMandar: Record<string, unknown> | null = null;
  private sombraAtribuicao = "";
  private ligacaoAvisada = false;
  /** A janela de liberar computador novo aberta agora (só uma por vez); `anulada` quando outro pedido chegou junto. */
  private janelaLigacao: { chave: string; anulada: boolean } | null = null;
  /** Pedidos que já abriram janela aqui (o painel escolher de novo abre de novo: muda o aprovador_em). */
  private janelasAbertas = new Set<string>();
  private semTelaAvisado = new Set<string>();
  /** Sessões que esperam na fila a conta da empresa delas: o registro diz uma vez só. */
  private semContaAvisada = new Set<string>();
  private falhaAtribuicao = new Map<string, number>();
  /** Conta da nuvem que a busca repôs no assistente sem login: quando pode repor de novo (epoch em segundos). */
  private reposta = new Map<string, number>();
  /** A conta atribuída que não está entrando: desde quando, quantas tentativas e se já virou alerta. */
  private trocaQueNaoSai: { conta: string; desde: number; vezes: number; avisado: boolean } | null = null;
  /** A troca automática que espera memória (memoria.ts): de qual conta em uso, desde quando e se ainda espera. */
  private esperaMemoria: { conta: string; desde: number; esperando: boolean } | null = null;
  private emFundo = new Set<Promise<unknown>>();
  private possesLimpas = false;
  /** Contas que a faxina da partida ainda não acertou (a nuvem não respondeu), e quando tentar de novo. */
  private faxina = new Set<string>();
  private faxinaEm = 0;
  private faxinaAte = 0;
  private impressaoConferida = false;
  private chaveDaInstalacao: boolean | null = null;
  private chaveLidaEm = 0;
  private registroTentado = new Map<string, number>();
  /** O último erro de cada login à espera do registro, já no log. */
  private esperaAvisada = new Map<string, string>();
  /** Contas que já foram conferidas com a nuvem pela identidade (e-mail + organização, 0035). */
  private reconciliadas = new Set<string>();
  private reconciliacaoTentada = new Map<string, number>();
  /** Duplicatas de contaId no estado local, calculadas uma vez por processo (a primeira que separa não esconde a outra). */
  private duplicadas: Set<string> | null = null;
  /** Quanto levou a última conversa com a nuvem (o painel mostra em Saúde). */
  ultimaBuscaMs: number | null = null;
  /** As trilhas das empresas separadas (0.18.0); só com nuvem. */
  trilhas: Trilhas | null = null;
  /** A prioridade de cada projeto deste computador (0.22.4); só com nuvem. */
  prioridades: Prioridades | null = null;
  /** A leitura da nuvem das contas que estão com outro computador, só para mostrar (0.25.1); só com nuvem, fora da sombra. */
  usoDaNuvem: UsoDaNuvem | null = null;
  /** A data em que o login de cada conta acaba, para a nuvem avisar antes (0.34.0). */
  prazoDoLogin: PrazoDoLogin | null = null;
  /** A pasta de cada cwd como a nuvem guarda (o contador e as trilhas usam a mesma). */
  private pastas: Pastas;
  private agentesConvertidos: { de: AgenteOpenBot[]; lista: AgentePasta[] } | null = null;
  /** A última atribuição que a nuvem mandou (o conserto da credencial põe esta conta). */
  ultimaAtribuicao: Atribuicao | null = null;
  /** Quando o agente subiu (a conta que a nuvem manda chega na primeira busca). */
  private iniciadoEm = 0;
  /** A versão mais nova publicada (lida no máximo a cada 6 h) e quando foi lida. */
  versaoNova: string | null = null;
  /** O `claude update` em andamento neste computador (o painel mostra "atualizando"). */
  assistenteAtualizando = false;
  /** A escolha do assistente aplicada no settings.json e quando (confere de novo a cada 10 minutos). */
  private assistenteModoAplicado: ModoAssistente | null = null;
  private assistenteAplicadoEm = 0;
  private versaoNovaLidaEm = 0;
  /** A configuração da instalação que veio no último agente_ola (atualizar_sozinho, fuso...). */
  private configNuvem: Record<string, unknown> = {};
  private vezPedidaEm = 0;
  private sozinhoNaoComecouEm = 0;
  private motivoSemVez: string | null = null;
  /** O episódio sem momento calmo em curso (motivo atual, desde quando, se já foi ao registro e à nuvem). */
  private semCalma: { motivo: string; desde: number; avisado: boolean } | null = null;
  /** A atualização sozinha esperando a calma: para qual versão, o tempo somado, a última passagem e se o evento já saiu. */
  private esperaCalma: { para: string; somado: number; vistoEm: number; avisado: boolean } | null = null;
  /** A versão nova que a trava recusou (o agente espera a nuvem ter as migrações dela); o painel mostra. */
  travaNuvem: TravaNuvem | null = null;
  /** Versão da trava que já virou evento (um por versão, não um a cada conferência). */
  private travaAvisada: string | null = null;
  /** A versão cujas funções e painel este computador está publicando agora (atualização completa). */
  publicando: string | null = null;
  private publicacaoPedidaEm = 0;
  private motivoSemPublicar: string | null = null;
  /** O fim de uma publicação que a nuvem ainda não recebeu (sem rede na hora): vai na busca seguinte. */
  private publicacaoAContar: { para: string; estado: "concluida" | "falhou"; motivo: string | null } | null = null;
  /** O que a nuvem já sabe de cada conta sobre precisar de login (e quando foi a última tentativa recusada). */
  private loginInformado = new Map<string, boolean>();
  private loginTentado = new Map<string, number>();
  /** Sessões que já avisaram "Prompt is too long" (uma vez a cada 10 min por sessão). */
  private errosAvisados = new Map<string, number>();
  /** Erros do log que já subiram (chave sem números) e quando, para não repetir; e os da última hora. */
  private errosDoLog = new Map<string, number>();
  private errosDoLogNaHora: number[] = [];

  /** O estado voltou da cópia boa (ou começou em branco) na partida: o evento sai no iniciar, com a nuvem já de pé. */
  private recuperacao: Recuperacao | null = null;
  /** As contas da última cópia boa e quando ela foi feita: a lista mudou (ou passou 1 hora), a cópia é refeita. */
  private contasDaCopia = "";
  private copiaEm = 0;

  constructor(private d: Dependencias) {
    const carregado = carregarEstadoDoAgente(d.c.estado, d.relogio.agoraMs());
    this.estado = carregado.estado;
    this.recuperacao = carregado.recuperacao;
    // provedor: os dois (a cópia do estado guarda todas as contas)
    this.contasDaCopia = Object.keys(this.estado.contas).sort().join(",");
    this.copiaEm = d.relogio.agora();
    d.cred.avisar = (texto) => d.log.erro(texto);
    // com o login guardado (0.32.0), quem lê a principal daqui recebe o login inteiro; sem ele, tudo passa direto
    this.cred = d.sombra ? new CredenciaisSombra(d.cred, d.log) : new CredenciaisGuardadas(d.cred, () => this.estado);
    // o estado pode ter voltado de uma cópia: não se sabe se a marca que ele lembra ainda é a da nuvem, e ela confirma
    if (this.estado.guardado && (this.recuperacao || d.nuvem)) this.estado.guardado.marca = "talvez";
    this.cj = new ClaudeJson(d.relogio, d.sombra, d.log);
    this.trocador = new Trocador(this.estado, this.cred, d.api, d.cli, this.cj, d.c, d.relogio, d.log, {
      // o login próprio (0.28.0) é só deste computador: renova sem posse; caído, não (a cópia pode ser de origem incerta,
      // e renovar uma cópia do login comum derrubaria o computador que o usa)
      // o login guardado (0.32.0) confere sozinho se pode girar, e sem a nuvem a posse já venceu (`podeGirar`)
      podeRenovar: (id) => !d.sombra && (this.loginGuardado?.livre(id) ?? true) && (!d.nuvem || !!this.posse?.temPosse(id)
        || this.loginGuardado?.girando === id
        || (this.estado.contas[id]?.proprio === true && !this.estado.contas[id]?.precisaLogin)),
      aoMudarPorFora: (id) => this.saiuPorFora(this.posse, id),
      aoConectar: (id) => this.fundo(this.registrarNaNuvem(id)),
      aoEvento: (tipo, texto, dados) => {
        // A nuvem gera os próprios alertas; daqui vai o resto (alerta local chega lá como aviso).
        const t = tipo === "alerta" ? "aviso" : tipo;
        if (d.nuvem && !d.sombra && tipo !== "info" && TIPOS_EVENTO_NUVEM.has(t))
          void d.nuvem.evento(t, this.semPastaPessoal(texto), tipo === "troca" ? this.comIdsDaNuvem(dados) : dados).catch(() => undefined);
        // a troca na trilha de uma empresa (0.18.0) não muda a principal: sem som, resumo nem modelo
        if (tipo === "troca" && !dados.empresa) {
          this.somDaTroca(); // em sombra o trocador não troca, então não chega aqui
          this.aplicarResumo();
          this.aplicarModelo(true);
        }
      },
      aoRenovar: (id) => void this.posse?.renovadas.add(id),
    }, () => this.salvar());
    this.trocador.sombra = d.sombra;
    // O Trocador do agy (v2): as peças dele (montagem-agy.ts) sobre o MESMO estado — a ativa e os relógios dele
    // são os campos próprios do estado, e as contas dele são só as com provedor "agy". Desde a v3 ele tem posse
    // e nuvem como o Claude (a posseAgy, abaixo): a nuvem decide também pelo agy (0057) e, quando ela atribui
    // uma conta a este computador, o Trocador obedece (aplicarAtribuicaoAgy); sem nuvem, sem atribuição dela ou
    // com nuvem de antes da v3, o ciclo do agy decide LOCAL, como o de uma instalação sem nuvem, com os mesmos
    // limiares da configuração. Sem conta do agy cadastrada, o ciclo dele não faz nada.
    this.trocadorAgy = novoTrocadorAgy({
      estado: this.estado,
      c: d.c,
      exec: d.exec ?? executorReal,
      relogio: d.relogio,
      log: d.log,
      salvar: () => this.salvar(),
      ganchos: {
        podeRenovar: () => !d.sombra,
        aoConectar: (id) => this.fundo(this.registrarNaNuvem(id)),
        aoRenovar: (id) => void this.posseAgy?.renovadas.add(id),
        aoMudarPorFora: (id) => this.saiuPorFora(this.posseAgy, id),
        ocupado: () => this.loginsAgy.emAndamento(),
        podeEntrar: (email) => EMAIL_VALIDO.test(email) && (this.permitidas()?.has(email) ?? true),
      },
    });
    this.trocadorAgy.sombra = d.sombra;
    this.pastas = new Pastas(d.c.home, undefined, () => {
      this.agentesOpenBot();
      return this.pastasDosAgentes;
    });
    this.contador = new Contador(d.c.registro, d.c.projetos, (ts, sessao) => this.trocador.contaEm(ts, sessao), () => d.relogio.agora(), this.pastas);
    this.outros = new ContadorOutros(d.c.registro, locaisOutros(d.c, d.sistema), () => d.relogio.agora(), this.pastas);
    this.logins = new Logins(this.trocador, this.cred, d.cli, d.relogio, (login, id) => this.loginTerminou(login, id), (id) => this.bloqueioProprio(id));
    // Os logins do agy pelo painel (v4): as peças dele (as mesmas da posseAgy, que são sem estado), o caminho
    // de importação de um token só e o término espelhando o do Claude. Enquanto um login destes está aberto,
    // o arquivo ativo do agy não é de conta nenhuma: o ciclo dele, a posse da ativa dele e a atribuição da
    // nuvem esperam (cicloAgy, a busca e aplicarAtribuicaoAgy conferem loginsAgy.emAndamento()).
    const pecasLoginAgy = pecasAgy(d.exec ?? executorReal, d.c);
    this.loginsAgy = new LoginsAgy(
      this.trocadorAgy,
      pecasLoginAgy.cred,
      pecasLoginAgy.cli,
      d.relogio,
      path.join(d.c.base, "login-agy"),
      (blob, pedido) => this.importarTokenAgy(blob, pedido),
      (login, id) => this.loginAgyTerminou(login, id),
    );
    if (d.nuvem) {
      this.posse = new PosseCofre(() => this.estado, this.trocador, this.cred, d.nuvem, () => this.chave, this.cj, d.relogio, d.log, () =>
        this.salvar(),
      );
      this.posse.semEscrita = () => (this.chaveDaInstalacao === false ? "a chave do cofre deste computador não é a da instalação" : null);
      // A posse do agy (v3): a mesma máquina, sobre o Trocador e o cofre de arquivos dele — as contas dos dois
      // provedores nunca se misturam porque cada PosseCofre só enxerga as contas do seu Trocador pela pasta e
      // pelo provedor do login (posse.ts). A chave do cofre e a nuvem são as mesmas da instalação.
      this.posseAgy = new PosseCofre(() => this.estado, this.trocadorAgy, pecasAgy(d.exec ?? executorReal, d.c).cred, d.nuvem, () => this.chave, this.cj, d.relogio, d.log, () =>
        this.salvar(),
      );
      this.posseAgy.semEscrita = () => (this.chaveDaInstalacao === false ? "a chave do cofre deste computador não é a da instalação" : null);
      // Uma conta parada subiu ao cofre com a posse curta: se o login dela vale aqui e a nuvem a tinha como "precisa
      // entrar de novo", a marca sai agora, enquanto a posse dá direito a isso (fora dela, a nuvem recusava).
      this.posse.aposDevolver = async (id) => {
        const c = this.estado.contas[id];
        if (!c || c.precisaLogin || this.loginInformado.get(id) === false) return;
        if (!this.loginProvado(c, this.d.relogio.agora())) return;
        await this.informarLogin(c);
      };
      this.trilhas = new Trilhas({
        estado: () => this.estado,
        trocador: this.trocador,
        posse: () => this.posse,
        cred: this.cred,
        cj: this.cj,
        nuvem: () => this.d.nuvem ?? null,
        pastaTrilhas: d.c.trilhas,
        claudeJson: d.c.claudeJson,
        relogio: d.relogio,
        log: d.log,
        salvar: () => this.salvar(),
        sombra: d.sombra,
        pastaDe: (cwd) => this.pastas.de(cwd),
        agentes: () => this.agentesNaNuvem(),
        agentesFalhou: () => this.agentesFalhou,
        barraIncertaHa: () => {
          const ms = this.d.openbot?.barraFalhaHaMs?.();
          return typeof ms === "number" ? ms / 1000 : null;
        },
        vivo: processoVivo,
        inicioDoProcesso,
        renovar: async (pasta) => void (await this.d.cli.renovar(pasta, 0)),
        aoTrocar: (empresa) => this.retomarHeadless(undefined, false, empresa),
        atribuida: () => this.ultimaAtribuicao?.conta_id ?? null,
        loginMorto: async (id) => {
          const c = this.estado.contas[id];
          if (c) await this.informarLogin(c);
        },
      });
      this.prioridades = new Prioridades({
        nuvem: () => this.d.nuvem ?? null,
        relogio: d.relogio,
        log: d.log,
        agentes: () => this.agentesNaNuvem(),
        pastaDe: (cwd) => this.pastas.de(cwd),
      });
      if (!d.sombra) {
        const uso = new UsoDaNuvem({ nuvem: () => this.d.nuvem ?? null, relogio: d.relogio, log: d.log });
        this.usoDaNuvem = uso;
        this.trocador.deFora = (contaId) => uso.de(contaId);
        this.prazoDoLogin = new PrazoDoLogin({
          nuvem: () => this.d.nuvem ?? null,
          contas: () => this.estado.contas,
          login: (c) => this.posse!.loginQueVale(c.id),
          relogio: d.relogio,
          log: d.log,
        });
      }
    }
    if (!d.sombra) {
      this.loginGuardado = new GuardaDoLogin({
        estado: () => this.estado,
        bruta: d.cred,
        trocador: this.trocador,
        posse: this.posse,
        nuvem: d.nuvem ?? null,
        relogio: d.relogio,
        log: d.log,
        salvar: () => this.salvar(),
        semResposta: () => this.contador.semResposta(),
      });
    }
  }

  /** Os agentes do OpenBot com a pasta como a nuvem guarda (a mesma lista enquanto a leitura não muda). */
  private agentesNaNuvem(): AgentePasta[] {
    const de = this.agentesOpenBot();
    if (this.agentesConvertidos?.de !== de) {
      const lista = de.map((a) => ({ pasta: pastaNaNuvem(relativaAPessoal(a.pasta, this.d.c.home)), nome: a.nome, titulo: a.titulo, ...this.secoesDe(a) }));
      this.agentesConvertidos = { de, lista };
    }
    return this.agentesConvertidos.lista;
  }

  /**
   * A cadeia de pastas da barra do OpenBot de um agente, como vai à nuvem e ao classificador (0.22.0): sem o campo quando
   * o OpenBot não lê a barra; null quando a pasta dele não se sabe (barra nunca lida, ou ele não estava na última leitura
   * boa: a nuvem mantém a que tinha, e o classificador diz se isso segura a conversa); senão a cadeia da última leitura
   * boa, ou vazia sem pasta.
   */
  private secoesDe(a: AgenteOpenBot): { secoes?: string[] | null } {
    const estado = this.d.openbot?.barraEstado?.();
    if (!estado) return {};
    if (estado === "sem_leitura" || a.secoes === null) return { secoes: null };
    return { secoes: a.secoes ? [...a.secoes] : [] };
  }

  /** Trabalho que roda solto (registro na nuvem, avisos): guardado para os testes e o desligamento esperarem. */
  fundo(p: Promise<unknown>): void {
    const q = p.catch((e) => this.d.log.erro(`tarefa: ${(e as Error).message}`)).finally(() => this.emFundo.delete(q));
    this.emFundo.add(q);
  }

  async esperar(): Promise<void> {
    while (this.emFundo.size) await Promise.all([...this.emFundo]);
  }

  get comNuvem(): boolean {
    return !!this.d.nuvem;
  }

  /**
   * O resumo da conversa acompanha a conta em uso: perto de `config.resumo` tokens nas que não são 20x, o automático do
   * Claude Code nas de 20x (resumo.ts). Em modo sombra não mexe em nada.
   */
  aplicarResumo(): void {
    if (this.d.sombra) return;
    const conta = this.estado.ativa ? this.estado.contas[this.estado.ativa] : null;
    const desejado = janelaDaConta(conta, this.estado.config.resumo ?? false);
    const antes = this.estado.resumoEscrito ?? null;
    try {
      const r = aplicarResumo(path.join(this.d.c.principalDir, "settings.json"), desejado, antes);
      if (r.daPessoa && antes !== null) this.d.log.info("resumo da conversa: o autoCompactWindow do assistente de código foi mudado à mão; o agente não mexe mais nele");
      if (r.mudou) this.d.log.info(`resumo da conversa: ${desejado === null ? "automático do assistente de código" : `perto de ${Math.round(desejado / 1000)} mil tokens`}${conta ? ` (${conta.email})` : ""}`);
      if (r.escrito !== antes) {
        this.estado.resumoEscrito = r.escrito;
        this.salvar();
      }
    } catch (e) {
      this.d.log.erro(`resumo da conversa: ${(e as Error).message}`);
    }
  }

  /**
   * O modelo do Claude Code acompanha a conta em uso: o que o painel escolheu para ela (modelo.ts). `forcar` na troca de
   * conta e quando o painel muda o modelo da conta em uso; fora disso, um modelo que a pessoa escolheu fica. Conta de que
   * a nuvem ainda não disse o modelo: não mexe. Em modo sombra não mexe em nada.
   */
  aplicarModelo(forcar: boolean): void {
    if (this.d.sombra) return;
    const conta = this.estado.ativa ? this.estado.contas[this.estado.ativa] : null;
    const modelos = this.estado.modelos ?? {};
    if (!conta?.contaId || !(conta.contaId in modelos)) return;
    const desejado = modelos[conta.contaId] ?? null;
    const escrito = this.estado.modeloEscrito ?? null;
    const original = this.estado.modeloOriginal ?? null;
    try {
      const r = aplicarModelo(path.join(this.d.c.principalDir, "settings.json"), desejado, escrito, original, forcar);
      if (r.daPessoa && escrito !== null) this.d.log.info("modelo: o model do assistente de código foi mudado à mão; o agente só volta a mexer na próxima troca de conta");
      if (r.mudou) this.d.log.info(`modelo: ${desejado ?? (original === null ? "o padrão do assistente de código" : `de volta a ${original}`)} (${conta.email})`);
      if (r.escrito !== escrito || r.original !== original) {
        this.estado.modeloEscrito = r.escrito;
        this.estado.modeloOriginal = r.original;
        this.salvar();
      }
    } catch (e) {
      this.d.log.erro(`modelo: ${(e as Error).message}`);
    }
  }

  /**
   * O que a nuvem disse da conta atribuída e deste computador: o modelo da conta (anotado antes da troca, que o lê) e a
   * saída enxuta. Modelo que mudou na conta em uso vale na hora.
   */
  private anotarDaNuvem(a: Atribuicao | null, enxugar: boolean): void {
    if (this.estado.enxugar !== enxugar) {
      this.estado.enxugar = enxugar;
      this.d.log.info(`saída enxuta ${enxugar ? "ligada" : "desligada"} neste computador`);
      this.salvar();
    }
    if (!a?.conta_id || a.modelo === undefined) return;
    const modelos = (this.estado.modelos ??= {});
    if (a.conta_id in modelos && modelos[a.conta_id] === a.modelo) return;
    modelos[a.conta_id] = a.modelo;
    this.salvar();
    const ativa = this.estado.ativa ? this.estado.contas[this.estado.ativa] : null;
    if (ativa?.contaId === a.conta_id) this.aplicarModelo(true);
  }

  /** Toca o som de troca, se estiver ligado. Solto: a troca não espera o som. */
  somDaTroca(forcar = false): Promise<boolean> {
    if (!this.d.exec || (!forcar && this.estado.config.som === false)) return Promise.resolve(false);
    return tocarSom(this.d.exec, this.d.sistema).then(
      (ok) => {
        if (!ok) this.d.log.info("som da troca: nenhum tocador de som neste sistema");
        return ok;
      },
      () => false,
    );
  }

  salvar(): void {
    try {
      salvarEstado(this.d.c.estado, this.estado);
      // provedor: os dois (a cópia do estado guarda todas as contas)
      const contas = Object.keys(this.estado.contas).sort().join(",");
      const agora = this.d.relogio.agora();
      if (contas !== this.contasDaCopia || agora - this.copiaEm >= 3600) {
        salvarCopiaBoa(this.d.c.estado, this.estado);
        this.contasDaCopia = contas;
        this.copiaEm = agora;
      }
    } catch (e) {
      this.d.log.erro(`não consegui salvar o estado: ${(e as Error).message}`);
    }
  }

  // ------------------------------------------------------------------------------------------------ partida

  async iniciar(opcoes: { laços?: boolean; ponte?: boolean } = {}): Promise<void> {
    fs.mkdirSync(this.d.c.contas, { recursive: true, mode: 0o700 });
    this.iniciadoEm = this.d.relogio.agora();
    const k = await this.d.guarda.ler(SEGREDO_COFRE).catch(() => null);
    this.chave = k ? Buffer.from(k, "base64") : null;
    if (this.chave && this.chave.length !== 32) this.chave = null;
    this.d.log.info(`agente ${VERSAO} ${this.d.sombra ? "em modo sombra " : ""}${this.comNuvem ? "com nuvem" : "sem nuvem"}`);
    this.avisarRecuperacao();
    if (opcoes.ponte !== false) await this.abrirPonte();
    this.aplicarResumo();
    this.aplicarModelo(false);
    if (opcoes.laços === false) return;
    this.laco(() => this.ciclo(), CICLO_S * 1000);
    if (this.comNuvem) this.laco(() => this.busca(), () => Math.max(2, Math.min(60, this.estado.config.intervaloS || 5)) * 1000);
    this.laco(() => this.registro(), 60_000);
  }

  /** Sessões que medem outra conta, já anotadas no log (uma linha por sessão, não uma por medida). */
  private sessoesDeOutraConta = new Set<string>();

  private avisarSessaoDeOutraConta(sessao: string, corpo: Record<string, unknown>): void {
    if (!sessao || this.sessoesDeOutraConta.has(sessao)) return;
    if (this.sessoesDeOutraConta.size > 200) this.sessoesDeOutraConta.clear();
    this.sessoesDeOutraConta.add(sessao);
    // numa conta deste computador, o log diz qual (sem isso não dava para saber, depois, de onde vinha o limite dela)
    const id = this.trocador.contaDeOutraSessao(corpo);
    const ativa = this.estado.ativa ? this.estado.contas[this.estado.ativa] : null;
    const onde = id ? `está em ${this.estado.contas[id]!.email}, não na em uso (${ativa?.email ?? "nenhuma"})` : "usa outra conta, não a em uso";
    this.d.log.info(`a sessão ${sessao.slice(0, 8)} ${onde}: o uso dela fica fora do painel e da troca`);
  }

  /** O estado estava ilegível na partida: diz o que voltou (no painel, nos eventos e alertas) e onde ficou o estragado. */
  private avisarRecuperacao(): void {
    const r = this.recuperacao;
    if (!r) return;
    this.recuperacao = null;
    const guardado = r.estragado ? path.basename(r.estragado) : null;
    const onde = guardado ? t(` O arquivo estragado ficou guardado como ${guardado}.`, ` The damaged file was kept as ${guardado}.`) : "";
    if (r.copiaDe !== null) {
      const quando = new Date(r.copiaDe).toLocaleString(idiomaAtual());
      this.trocador.evento(
        "erro",
        t(
          `O estado deste computador estava ilegível (desligamento brusco?) e voltou da cópia de ${quando}: as contas e a configuração de então.${onde}`,
          `This computer's state was unreadable (sudden shutdown?) and came back from the copy of ${quando}: the accounts and settings of that time.${onde}`,
        ),
      );
    } else {
      this.trocador.evento(
        "erro",
        t(
          `O estado deste computador estava ilegível (desligamento brusco?) e não havia cópia: as contas voltam pelas pastas em até 1 minuto; confira em Contas.${onde}`,
          `This computer's state was unreadable (sudden shutdown?) and there was no copy: the accounts come back from their folders within 1 minute; check Accounts.${onde}`,
        ),
      );
    }
    this.salvar();
  }

  parar(): void {
    this.parado = true;
    this.logins.encerrar();
    this.loginsAgy.encerrar();
    this.ponte?.close();
  }

  private laco(fn: () => Promise<void>, intervalo: number | (() => number)): void {
    const proximo = () => (typeof intervalo === "number" ? intervalo : intervalo());
    const rodar = async () => {
      if (this.parado) return;
      try {
        await fn();
      } catch (e) {
        this.d.log.erro(`laço: ${(e as Error).message}`);
      }
      if (!this.parado) this.d.relogio.agendar(() => void rodar(), proximo());
    };
    this.d.relogio.agendar(() => void rodar(), 10);
  }

  private abrirPonte(): Promise<void> {
    return new Promise((resolve) => {
      const s = criarPonte(this.alvoPonte(), this.d.porta, chaveDaPonte(this.d.c.ponteChave));
      s.on("error", (e: NodeJS.ErrnoException) => {
        this.d.log.erro(`ponte local não abriu na porta ${this.d.porta}: ${e.code ?? e.message}`);
        resolve();
        // outro programa na porta: tenta de novo daqui a pouco (a chave não vaza: quem pede manda só a prova dela)
        if (!this.ponte && !this.parado) this.d.relogio.agendar(() => void this.abrirPonte(), 15_000);
      });
      s.listen(this.d.porta, "127.0.0.1", () => {
        this.ponte = s;
        resolve();
      });
    });
  }

  // ------------------------------------------------------------------------------------------------ ciclo local

  /** O login do assistente no Gerenciador de Credenciais do Windows (a troca pelo arquivo não vale): o estado lido. */
  private loginNoGerenciador: boolean | null = null;
  private loginNoGerenciadorEm = 0;

  /**
   * No Windows, de 10 em 10 minutos: o assistente passou a guardar o login no Gerenciador de Credenciais? A marca que
   * liga isso chega sozinha (o recurso liga aos poucos), então muda com o agente rodando. Quando liga, sai um evento de
   * erro (vai ao painel), e a Saúde mostra a mesma coisa.
   */
  private conferirLoginDoWindows(instante: number): void {
    if (this.d.sistema !== "windows" || instante - this.loginNoGerenciadorEm < 600) return;
    this.loginNoGerenciadorEm = instante;
    const agora = loginNoGerenciadorDoWindows(this.d.c.home);
    if (agora === this.loginNoGerenciador) return;
    const antes = this.loginNoGerenciador;
    this.loginNoGerenciador = agora;
    if (agora) {
      this.trocador.evento(
        "erro",
        t(
          "Neste computador o assistente passou a guardar o login no Gerenciador de Credenciais do Windows, e o Reveza ainda troca só o arquivo de credenciais: as trocas daqui não valem nas sessões até a versão que traz esse suporte.",
          "On this computer the assistant now keeps its sign-in in Windows Credential Manager, and Reveza still switches only the credentials file: switches here do not reach the sessions until the version that brings this support.",
        ),
      );
    } else if (antes) {
      this.trocador.evento("info", t("O assistente voltou a guardar o login no arquivo de credenciais: as trocas deste computador voltam a valer.", "The assistant keeps its sign-in in the credentials file again: this computer's switches work again."));
    }
  }

  async ciclo(): Promise<void> {
    if (this.emCiclo) return;
    this.emCiclo = true;
    try {
      this.conferirLoginDoWindows(this.d.relogio.agora());
      const pendentes = await this.trocador.geral.com(async () => {
        const t = this.d.relogio.agora();
        if (t - this.pastasEm >= 60) {
          this.pastasEm = t;
          await this.trocador.arrumarPastas(this.logins.pastas());
          // solto: ele pede a trava que esta volta tem, e fala com a internet. Em sombra, o login à espera é do outro agente
          if (!this.d.sombra) this.fundo(this.conferirLogins());
        }
        this.trocador.registrarHistorico(t);
        this.vigiarCriticas(t);
        this.vigiarPrioridade(t);
        this.retomarAdiadas();
        this.retomarNaVolta(t);
        if (!this.comNuvem && this.estado.config.modo === "rodizio" && !this.estado.proximoRodizioEm) {
          agendarRodizio(this.estado, t, this.d.aleatorio);
        }
        const ativa = await this.trocador.conferirPrincipalDentro();
        const lista: string[] = [];
        // Na sombra, outro gestor já lê as mesmas contas: ler 5 vezes menos não dobra o pedido no serviço de uso.
        const fator = this.d.sombra ? FATOR_LEITURA_SOMBRA : 1;
        for (const [id, c] of Object.entries(this.estado.contas)) {
          // Conta de outro provedor (agy): quem lê é o ciclo dela (cicloAgy). O Trocador do Claude não acha
          // o login dela no formato dele e a marcaria "sem login guardado" à toa, entre uma leitura e outra.
          if (provedorDe(c) !== "claude") continue;
          // o login próprio caído (0.28.0) só volta pelo Entrar neste computador: uma leitura que desse certo o daria
          // por vivo, e a cópia na pasta pode ser de origem incerta (a do login comum, depois de um estado perdido)
          if (c.proprio && c.precisaLogin) continue;
          const ultima = this.trocador.ultimaLeitura[id] ?? 0;
          if (id === ativa) {
            const fresca = c.fonte === "sessao" && t - (c.lidoEm ?? 0) < MEDIDA_FRESCA_S;
            // Perto do gatilho a leitura não espera: agentes em paralelo gastam vários pontos por minuto, e a troca
            // precisa acontecer antes de a conta esgotar (11/10/2026: a conta foi de 95% a 100% entre duas leituras).
            const pct = pctEfetivo(c, t) ?? 0;
            const perto = pct >= Math.min(this.estado.config.aviso, gatilhoDeTroca(this.estado) - 10);
            if (perto ? t - ultima >= LER_ATIVA_PERTO_S * fator : !fresca && t - ultima >= LER_ATIVA_S * fator) lista.push(id);
          } else if (!c.pausada && !this.trocador.entrouPorFora(id) && t - ultima >= LER_ESTACIONADA_S * fator) lista.push(id);
        }
        return lista;
      });
      for (const id of pendentes) await this.lerNoPrazo(id);
      if (!this.comNuvem || this.d.sombra) await this.agir();
      // este computador saiu da instalação com um login guardado: as sessões voltam a ter o login inteiro
      if (!this.d.nuvem && this.estado.guardado) await this.loginGuardado?.passo(false);
      // o ciclo do agy roda sempre (a decisão dele é da nuvem quando ela atribui, local no resto — agirAgy):
      // um erro nele nunca derruba o ciclo do Claude
      await this.cicloAgy().catch((e) => this.d.log.erro(`ciclo do agy: ${(e as Error).message}`));
      this.salvar();
      this.retratarBarra();
      this.talvezConferirRegistros();
    } finally {
      this.emCiclo = false;
    }
  }

  private gravadorBarra: GravadorBarra | null = null;

  /**
   * O retrato da barra do Mac (0.24.0): a conta em uso, as contas e a conta de cada agente do OpenBot, gravado só quando
   * muda. Só lê o estado; no modo sombra não grava (quem troca é o outro agente, e o retrato dele é o que vale).
   */
  private retratarBarra(): void {
    if (!this.d.barra || this.d.sombra) return;
    try {
      this.gravadorBarra ??= new GravadorBarra(this.d.barra, this.d.log);
      const p = this.trocador.publico() as { contas: FonteRetrato["contas"]; eventos: { em: number; tipo: string; texto: string }[] };
      const t = this.d.relogio.agora();
      const alerta = p.eventos.find((e) => (e.tipo === "alerta" || e.tipo === "limite") && t - e.em < 3600) ?? null;
      const trilhas = this.trilhas;
      this.gravadorBarra.gravar(
        retratoDaBarra({
          versao: VERSAO,
          agora: t,
          contas: p.contas,
          agentes: this.d.openbot?.agentes ? this.agentesOpenBot().map((a) => ({ nome: a.nome, pasta: a.pasta })) : null,
          contaDaPasta: (pasta) => trilhas?.contaDaPasta(pasta) ?? null,
          alerta: alerta ? { texto: alerta.texto, em: alerta.em } : null,
        }),
      );
    } catch (e) {
      this.d.log.info(`barra do Mac: ${(e as Error).message}`);
    }
  }

  /**
   * Uma leitura do ciclo, com prazo. O ciclo espera uma conta por vez: a que não terminava parava tudo o que ele faz (ler as
   * outras, conferir a principal, retomar sessão), por horas e sem uma linha no registro (24/12/2026).
   */
  private async lerNoPrazo(id: string): Promise<void> {
    const fim = () => `não terminou em ${LEITURA_PRESA_S / 60} min; sigo sem ela`;
    await noPrazo(this.d.relogio, this.lerUsoConta(id), LEITURA_PRESA_S, fim).catch((e: Error) => {
      if (!(e instanceof ForaDoPrazo)) throw e;
      this.d.log.erro(`a leitura de ${this.estado.contas[id]?.email ?? id} ${e.message}`);
      this.lidaSemTerminar(id);
    });
  }

  /**
   * O que não se leu no cofre de senhas e já está no registro (quem lia, e de que conta): uma linha por episódio, e não uma por
   * tentativa (0.33.3). O texto do erro não serve para comparar: a conta que chega do cofre ganha uma pasta nova a cada vez.
   */
  private semResposta = new Map<string, string>();

  private dizerMuda(quem: string, conta: string, dizer: () => void): void {
    if (this.semResposta.get(quem) !== conta) dizer();
    this.semResposta.set(quem, conta);
  }

  /** A leitura que não terminou segurou o ciclo: a próxima da conta parada espera meia hora; a em uso não pode esperar. */
  private lidaSemTerminar(id: string): void {
    this.trocador.ultimaLeitura[id] = this.d.relogio.agora() + (id === this.estado.ativa ? 0 : RECUO_RENOVAR_S - LER_ESTACIONADA_S);
  }

  /**
   * Lê o uso de uma conta. Com nuvem, conta parada só é lida com a posse (curta): a nuvem só aceita o número de quem
   * tem a conta em mãos, e só quem tem a posse renova. Sem posse (a conta está com outro computador), quem lê é ele.
   */
  async lerUsoConta(id: string, forcar = false): Promise<void> {
    const c = this.estado.contas[id];
    if (!c) return;
    // Conta do agy: quem lê é o Trocador dela, nunca o do Claude (ver o comentário no ciclo()). Com a vez dele: um login pedido
    // no meio tiraria o arquivo ativo de baixo da leitura (0.33.6).
    if (provedorDe(c) === "agy") return this.trocadorAgy.geral.com(() => this.trocadorAgy.lerUso(id, forcar));
    if (!this.posse || this.d.sombra || id === this.estado.ativa || !c.contaId) return this.trocador.lerUso(id, forcar);
    // a de um projeto (0.18.0) se lê também com a nuvem fora do ar: quem renova o login dela são as sessões, não o agente
    if (this.posse.temPosse(id) || (this.posse.pegou(id) && this.trocador.trilhaDe(id))) {
      await this.trocador.lerUso(id, forcar);
      return this.relatarUso(true).catch(() => undefined);
    }
    if (!this.online) return;
    const blob = await this.cred.ler(c.pasta);
    const motivo = blob && expiraEm(blob) > this.d.relogio.agora() + VENCIDO_EM_S + 60 ? "leitura" : "renovacao";
    let etapa = "a leitura de uso";
    let largada = false;
    let muda = false;
    const r = await this.posse
      .com(id, motivo, async () => {
        await this.trocador.lerUso(id, true);
        etapa = "o relato de uso à nuvem";
        await this.relatarUso(true);
        etapa = "o aviso à nuvem de que ela pede login";
        // login morto descoberto agora: a nuvem fica sabendo enquanto a posse está na mão (depois ela recusa o aviso)
        const atual = this.estado.contas[id];
        if (atual?.precisaLogin && this.loginInformado.get(id) !== true) await this.informarLogin(atual);
        return true;
      }, { etapa: () => etapa })
      .catch((e) => {
        largada = e instanceof ForaDoPrazo; // a linha dela já saiu (posse.ts)
        muda = e instanceof CopiaNaoConferida;
        const linha = `leitura de ${c.email} com posse: ${(e as Error).message}`;
        if (muda) this.dizerMuda(id, id, () => this.d.log.erro(linha));
        else if (!largada) this.d.log.erro(linha);
        return null;
      });
    if (!muda) this.semResposta.delete(id);
    if (largada) this.lidaSemTerminar(id);
    else if (r === null) this.trocador.ultimaLeitura[id] = this.d.relogio.agora();
  }

  /**
   * Decisão local: sem nuvem, é ela que troca; no modo sombra roda sempre (com a configuração local, que a importação
   * traz do roteador antigo) para o log dizer o que o agente faria.
   */
  async agir(limite = false): Promise<void> {
    if (this.comNuvem && !this.d.sombra) return;
    await this.trocador.geral.com(async () => {
      const t = this.d.relogio.agora();
      // 0.25.0: só as contas do Claude (as do agy decidem no ciclo delas)
      const [acao, alvo] = decidir(vistaDoProvedor(this.estado, "claude"), t, limite, this.d.sorteio ?? sorteioReal);
      const ativa = this.estado.ativa;
      if (acao !== "trocar" && acao !== "rodizio") this.esperaMemoria = null;
      if (acao === "aviso") {
        this.estado.proxima = alvo;
        const chave = `${ativa}>${alvo}`;
        if (this.aviso !== chave && ativa) {
          this.aviso = chave;
          const p = pctEfetivo(this.estado.contas[ativa]!, t) ?? 0;
          const prox = alvo ? this.estado.contas[alvo]!.email : "nenhuma livre";
          this.trocador.evento("aviso", `${this.estado.contas[ativa]!.email} chegou a ${p.toFixed(0)}%. Próxima: ${prox}.`);
          for (const id of Object.keys(this.estado.contas)) {
            const fator = this.d.sombra ? FATOR_LEITURA_SOMBRA : 1;
            if (provedorDe(this.estado.contas[id]) !== "claude") continue; // a do agy: quem lê é o ciclo dela
            if (id !== ativa && t - (this.trocador.ultimaLeitura[id] ?? 0) > LER_ESTACIONADA_AVISO_S * fator) await this.trocador.lerUso(id);
          }
        }
      } else if (acao === "trocar" || acao === "rodizio") {
        const c = ativa ? this.estado.contas[ativa] : undefined;
        const p = c ? pctEfetivo(c, t) : null;
        const motivo =
          acao === "rodizio"
            ? "rodízio"
            : c?.pausada
              ? "a conta em uso foi pausada"
              : c?.precisaLogin
                ? "a conta em uso precisa entrar de novo"
                : limite
                  ? "a sessão bateu o limite"
                  : p !== null && p >= 100
                    ? "chegou a 100%"
                    : `chegou a ${gatilhoDeTroca(this.estado).toFixed(0)}%`;
        // esperando memória, o ciclo seguinte decide de novo (e o rodízio não é reagendado)
        if (!(await this.esperarMemoriaParaTrocar(motivo))) {
          const r = await this.trocador.trocarDentro(alvo, motivo);
          if (r.ok) {
            this.aviso = null;
            this.esperaMemoria = null;
            this.retomarHeadless();
          }
          agendarRodizio(this.estado, t, this.d.aleatorio);
        }
      } else if (acao === "reagendar") {
        agendarRodizio(this.estado, t, this.d.aleatorio);
        this.trocador.evento("info", "Rodízio: nenhuma outra conta livre agora; tento de novo mais tarde.");
      } else if (acao === "sem_livre") {
        this.estado.proxima = null;
        if (this.semLivre !== ativa) {
          this.semLivre = ativa;
          this.trocador.evento("erro", "Nenhuma conta livre para trocar; as sessões esperam o reset.");
        }
      } else {
        this.estado.proxima = this.estado.ativa ? candidata(vistaDoProvedor(this.estado, "claude"), t) : null;
        this.semLivre = null;
      }
      this.salvar();
    });
  }

  /**
   * O ciclo do agy (v2), irmão menor do `ciclo()`: confere a principal dele e lê o uso das contas dele que
   * venceram. A decisão é da nuvem quando ela atribui uma conta do agy a este computador (v3; a troca em si
   * acontece na busca, em aplicarAtribuicaoAgy) e LOCAL no resto (agirAgy sabe a precedência). Sem nenhuma
   * conta do agy, não faz nada e não roda o programa dele. A leitura de uso do agy é a da credencial ativa
   * (o /usage responde sempre por ela, provado no servidor): a da ativa vem do /usage; a das estacionadas é
   * LOCAL, sem chamar o programa — as janelas guardadas dela com os resets vencidos zerados pelo relógio
   * (troca.ts, lerUsoEstacionadaAgy). Estacionada com conta na nuvem: a leitura local é relatada com a posse
   * curta, como a leitura do Claude (a nuvem só aceita o número de quem tem a conta em mãos).
   */
  /** O agy está neste computador? (0.25.0; a dependência dos testes, ou o programa achado no PATH ou no lugar dele) */
  temAgy(): boolean {
    return (this.d.temAgy ?? agyInstalado)();
  }

  /** O que este computador roda, para a nuvem (0.25.0): o Claude sempre; o agy se o programa dele está aqui. */
  provedores(): string[] {
    return this.temAgy() ? ["claude", "agy"] : ["claude"];
  }

  async cicloAgy(): Promise<void> {
    // Com um login do agy aberto pelo painel (v4), o arquivo ativo não é da conta ativa (é o login novo
    // nascendo, ou nada): conferir a principal, ler uso e decidir mexeriam no arquivo errado. O ciclo espera
    // o login terminar — são minutos, e ele restaura a ativa ao sair.
    if (this.loginsAgy.emAndamento()) return;
    const temAgy = Object.values(this.estado.contas).some((c) => provedorDe(c) === "agy");
    // 0.25.0: sem o programa do agy neste computador, não há o que ler nem trocar (cada leitura seria um erro)
    if (!temAgy || !this.temAgy()) return;
    const tr = this.trocadorAgy;
    const relatar: string[] = [];
    await tr.geral.com(async () => {
      const t = this.d.relogio.agora();
      if (this.estado.config.modo === "rodizio" && !this.estado.proximoRodizioAgyEm) {
        const vista = vistaDoProvedor(this.estado, "agy");
        agendarRodizio(vista, t, this.d.aleatorio);
        aplicarVistaDoProvedor(this.estado, vista, "agy");
      }
      const ativa = await tr.conferirPrincipalDentro();
      if (ativa) await tr.valerDaPasta(ativa, "ciclo");
      const fator = this.d.sombra ? FATOR_LEITURA_SOMBRA : 1;
      for (const [id, c] of Object.entries(this.estado.contas)) {
        if (provedorDe(c) !== "agy" || c.pausada || tr.entrouPorFora(id)) continue;
        const ultima = tr.ultimaLeitura[id] ?? 0;
        const intervalo = (id === ativa ? LER_ATIVA_S : LER_ESTACIONADA_S) * fator;
        if (t - ultima >= intervalo) {
          await tr.lerUso(id).catch((e) => this.d.log.erro(`leitura de uso do agy de ${c.email}: ${(e as Error).message}`));
          if (id !== ativa && c.contaId) relatar.push(id);
        }
      }
    });
    // Fora da trava do Trocador (a posse chama a sincronização, que lê a pasta): a leitura local das
    // estacionadas chega à nuvem com a posse curta dela, para a decisão da nuvem enxergar as janelas delas.
    if (this.posseAgy && !this.d.sombra && this.online) {
      for (const id of relatar) {
        await this.posseAgy
          .com(id, "leitura", async () => {
            await this.relatarUso(true);
            return true;
          })
          .catch(() => null);
      }
    }
    await this.agirAgy();
    this.salvar();
  }

  /**
   * A decisão local do agy: a mesma `decidir()` do Claude sem nuvem, sobre a vista do provedor (decisao.ts) —
   * mesmos limiares da configuração (aviso, troca, modo, espera entre trocas), candidatas só entre as contas
   * dele. Sem retomada de sessão: a sessão aberta do agy não troca de conta (docs/AGY.md).
   *
   * PRECEDÊNCIA (v3): a nuvem manda. Se a busca trouxe atribuição do agy dela (estado.nuvem.atribuicaoContaAgy),
   * o Trocador já obedeceu nela (aplicarAtribuicaoAgy) e esta decisão local NÃO roda — duas decisões brigando
   * pela mesma conta trocariam sem parar. Sem nuvem, sem atribuição dela, ou com nuvem de antes da v3 (que não
   * manda o campo), vale esta decisão local, como na v2.
   */
  async agirAgy(): Promise<void> {
    if (this.comNuvem && !this.d.sombra && this.estado.nuvem.atribuicaoContaAgy) return;
    const tr = this.trocadorAgy;
    await tr.geral.com(async () => {
      if (this.loginsAgy.emAndamento()) return; // aberto depois da leitura de uso, que solta a vez (0.33.6)
      const t = this.d.relogio.agora();
      const vista = vistaDoProvedor(this.estado, "agy");
      const [acao, alvo] = decidir(vista, t, false, this.d.sorteio ?? sorteioReal);
      aplicarVistaDoProvedor(this.estado, vista, "agy");
      const ativa = tr.ativaAtual;
      if (acao === "aviso") {
        this.estado.proximaAgy = alvo;
        const chave = `${ativa}>${alvo}`;
        if (this.avisoAgy !== chave && ativa) {
          this.avisoAgy = chave;
          const p = pctEfetivo(this.estado.contas[ativa]!, t) ?? 0;
          const prox = alvo ? this.estado.contas[alvo]!.email : "nenhuma livre";
          tr.evento("aviso", `${this.estado.contas[ativa]!.email} (agy) chegou a ${p.toFixed(0)}%. Próxima: ${prox}.`);
        }
      } else if (acao === "trocar" || acao === "rodizio") {
        const c = ativa ? this.estado.contas[ativa] : undefined;
        const p = c ? pctEfetivo(c, t) : null;
        const motivo =
          acao === "rodizio"
            ? "rodízio"
            : c?.pausada
              ? "a conta em uso foi pausada"
              : c?.precisaLogin
                ? "a conta em uso precisa entrar de novo"
                : p !== null && p >= 100
                  ? "chegou a 100%"
                  : `chegou a ${gatilhoDeTroca(this.estado).toFixed(0)}%`;
        const r = await tr.trocarDentro(alvo!, motivo);
        if (r.ok) this.avisoAgy = null;
        const vista2 = vistaDoProvedor(this.estado, "agy");
        agendarRodizio(vista2, t, this.d.aleatorio);
        aplicarVistaDoProvedor(this.estado, vista2, "agy");
      } else if (acao === "reagendar") {
        const vista2 = vistaDoProvedor(this.estado, "agy");
        agendarRodizio(vista2, t, this.d.aleatorio);
        aplicarVistaDoProvedor(this.estado, vista2, "agy");
        tr.evento("info", "Rodízio do agy: nenhuma outra conta livre agora; tento de novo mais tarde.");
      } else if (acao === "sem_livre") {
        this.estado.proximaAgy = null;
        if (this.semLivreAgy !== ativa) {
          this.semLivreAgy = ativa;
          tr.evento("erro", "Nenhuma conta do agy livre para trocar; as sessões novas esperam o reset.");
        }
      } else {
        this.estado.proximaAgy = ativa ? candidata(vista, t) : null;
        this.semLivreAgy = null;
      }
      this.salvar();
    });
  }

  /**
   * A troca (ou a volta da janela) liberou as sessões sem tela da fila. `so`: só esta sessão (a atrasada na troca volta
   * sozinha, sem levar junto as que esperam uma conta livre). `liberadas`: só as que já foram liberadas e esperam (o
   * processo delas sair, ou a vez delas): é o que o ciclo confere.
   *
   * Uma por vez: a retomada que o Reveza abriu e ainda roda segura as outras (10/11/2026: 13 passadas sem tela reabertas
   * no mesmo segundo, uns 1,9 GB juntas). Da mesma rotina (REVEZA_ROTINA) só volta a passada mais nova, e nenhuma se
   * outra passada dela começou depois do corte. Conversa de agente do OpenBot continua pelo próprio OpenBot
   * (continuarNoOpenBot), sem cópia.
   *
   * `trilha`: a troca foi na trilha desta empresa (0.18.0), e só as sessões dela voltam; sem ela, só as da principal.
   * As já liberadas (`liberadas`) e a sessão pedida (`so`) voltam de qualquer trilha: quem liberou já decidiu.
   */
  /** A sessão espera a nuvem confirmar a trava da conta em uso: confirmou, a fila a abre na hora. */
  private confirmarTravaERetomar(sessao: string, empresa?: string): void {
    const tr = this.trilhas;
    if (!tr || !empresa) return;
    this.fundo(tr.confirmarTrava(empresa).then((ok) => {
      if (ok) this.retomarHeadless(sessao);
    }));
  }

  /** A espera pela conta da empresa também tem prazo: passado ele, a sessão não volta sozinha dias depois. */
  private venceuEsperandoConta(f: ItemFila, t: number, prazo: number): boolean {
    if (t - f.em <= prazo) return false;
    f.estado = "descartada";
    this.semContaAvisada.delete(f.sessao);
    this.trocador.evento(
      "aviso",
      `A sessão ${f.sessao.slice(0, 8)} esperou a conta do projeto além do prazo e não será reaberta sozinha. Retome à mão se ainda precisar.`,
      { sessao: f.sessao },
    );
    return true;
  }

  retomarHeadless(so?: string, liberadas = false, trilha?: string): void {
    if (!this.estado.config.retomarHeadless) return;
    const t = this.d.relogio.agora();
    this.descartarSuperadas();
    let ocupada: string | null | undefined;
    const retomadaViva = (): string | null => (ocupada === undefined ? (ocupada = this.retomadaSemTelaViva(t)) : ocupada);
    // a mais antiga primeiro (a fila guarda a mais nova na frente)
    for (const f of [...this.estado.fila].reverse()) {
      if (f.tipo !== "headless" || f.estado !== "aguardando" || (so !== undefined && f.sessao !== so)) continue;
      if (liberadas && f.liberadaEm === undefined && f.vivo === undefined) continue;
      if (so === undefined && !liberadas && f.trilha !== trilha) continue;
      const lida = lerSessao(this.d.c.projetos, f.sessao, this.d.c.home);
      const openbot = lida?.programa === "openbot" && !!this.d.openbot;
      // entrada velha (de antes de ligar a opção, ou importada) não volta a rodar sozinha; o prazo conta até a liberação
      f.liberadaEm ??= t;
      const prazo = openbot ? FILA_VALIDA_OPENBOT_S : FILA_VALIDA_S;
      if (f.liberadaEm - f.em > prazo) {
        f.estado = "descartada";
        continue;
      }
      if (openbot) {
        // só as contas dela: sem a conta da unidade agora, a conversa espera na fila em vez de continuar em outra
        const destino = this.trilhas?.retomada(lida!.cwd, f.trilha);
        if (destino && "espera" in destino) {
          if (this.venceuEsperandoConta(f, t, prazo)) continue;
          if (destino.empresa && f.trilha !== destino.empresa) {
            f.trilha = destino.empresa;
            this.trilhas?.manterPedida(destino.empresa);
          }
          this.confirmarTravaERetomar(f.sessao, destino.empresa);
          continue;
        }
        this.continuarNoOpenBot(f, t);
        continue;
      }
      if (lida && !lida.programa) {
        const outra = retomadaViva();
        if (outra !== null && outra !== f.sessao) {
          this.esperarVez(f, outra);
          continue;
        }
      }
      const r = this.retomar(f.sessao, f.vivo !== undefined, lida, f.rotina, f.trilha);
      if (r && "cwd" in r) {
        f.retomadaEm = t;
        ocupada = f.sessao;
      }
      if (r && "vivo" in r) {
        // A conversa ainda roda: o processo que bateu o limite (ele pode seguir relendo o login e trabalhando na conta
        // nova) ou uma retomada anterior. Outra cópia faria o mesmo trabalho de novo (10/11/2026: um claude -p reaberto
        // duas vezes, em duas trocas seguidas). Fica na fila, e o ciclo confere até o processo sair.
        if (f.vivo !== r.vivo) {
          f.vivo = r.vivo;
          this.d.log.info(`sessão ${f.sessao.slice(0, 8)}: ainda roda no processo ${r.vivo}; não abro outra cópia`);
          this.trocador.evento(
            "info",
            `A sessão ${f.sessao.slice(0, 8)} ainda roda neste computador (processo ${r.vivo}); o Reveza não abre outra cópia e a retoma quando esse processo sair, se ela tiver parado no limite.`,
            { sessao: f.sessao },
          );
        }
        continue;
      }
      // liberada e sem a conta da empresa: o ciclo confere de novo (retomarAdiadas) até a conta soltar
      if (r && "semConta" in r) {
        if (this.venceuEsperandoConta(f, t, prazo)) continue;
        // parou no login da principal: passa a contar como pedido da trilha, para a nuvem dar a conta da unidade
        if (r.empresa && f.trilha !== r.empresa) {
          f.trilha = r.empresa;
          this.trilhas?.manterPedida(r.empresa);
        }
        continue;
      }
      f.estado = r && ("cwd" in r || "sozinha" in r) ? "retomada" : "descartada";
      if (r && "cwd" in r) this.trocador.evento("retomada", `Retomei a sessão de terminal ${f.sessao.slice(0, 8)} em ${path.basename(r.cwd)}.`, { sessao: f.sessao });
      else if (r && "sozinha" in r)
        this.trocador.evento("retomada", `A sessão ${f.sessao.slice(0, 8)} voltou a trabalhar sozinha na conta nova; o Reveza não abriu outra cópia.`, { sessao: f.sessao });
      else if (r && "programa" in r)
        this.trocador.evento(
          "info",
          `A sessão ${f.sessao.slice(0, 8)} é do ${r.programa}, que a reabre sozinho na conta nova; o Reveza não abre outra cópia dela.`,
          { sessao: f.sessao },
        );
    }
  }

  /** As sessões sem tela já liberadas que esperam (o próprio processo sair, ou a vez delas): o ciclo confere de novo. */
  private retomarAdiadas(): void {
    if (this.estado.fila.some((f) => f.tipo === "headless" && f.estado === "aguardando" && (f.liberadaEm !== undefined || f.vivo !== undefined))) {
      this.retomarHeadless(undefined, true);
    }
  }

  /**
   * Sem conta livre para trocar, a sessão sem tela volta quando a própria conta volta: a conta que encheu é a em uso, o
   * reset das janelas que encheram já passou e ela está abaixo do gatilho de troca. Sem isso, só uma troca de conta
   * fazia a fila andar.
   */
  private retomarNaVolta(t: number): void {
    for (const tr of Object.values(this.estado.trilhas ?? {})) this.retomarNaVoltaDaConta(t, tr.conta, tr.empresa);
    this.retomarNaVoltaDaConta(t, this.estado.ativa, undefined);
  }

  /** A conta em uso (na principal, ou na trilha `empresa`) voltou a ter crédito: as sessões dela que pararam nela voltam. */
  private retomarNaVoltaDaConta(t: number, ativa: string | null, empresa: string | undefined): void {
    const c = ativa ? this.estado.contas[ativa] : undefined;
    if (!ativa || !c || c.precisaLogin || c.pausada) return;
    if ((pctEfetivo(c, t) ?? 100) >= gatilhoDeTroca(this.estado)) return;
    const voltaram = this.estado.fila.filter(
      (f) =>
        f.tipo === "headless" && f.estado === "aguardando" && f.liberadaEm === undefined && f.vivo === undefined && f.conta === ativa && f.trilha === empresa &&
        f.voltaEm !== undefined && t >= f.voltaEm,
    );
    if (!voltaram.length || !this.estado.config.retomarHeadless) return;
    this.trocador.evento("info", `${c.email} voltou a ter crédito: as sessões sem tela que pararam nela voltam, uma por vez.`, { conta: ativa });
    for (const f of voltaram) f.liberadaEm = t;
    this.retomarHeadless(undefined, true);
  }

  /** Uma retomada sem tela que o Reveza abriu e ainda roda (a sessão dela), ou null. */
  private retomadaSemTelaViva(t: number): string | null {
    for (const f of this.estado.fila) {
      if (f.tipo !== "headless" || f.estado !== "retomada" || f.retomadaEm === undefined || t - f.retomadaEm > FILA_VALIDA_S) continue;
      if (this.d.cli.sessaoViva(f.sessao, this.d.c.projetos) !== null) return f.sessao;
    }
    return null;
  }

  private vezAvisada = new Set<string>();

  private esperarVez(f: ItemFila, outra: string): void {
    if (this.vezAvisada.has(f.sessao)) return;
    if (this.vezAvisada.size > 200) this.vezAvisada.clear();
    this.vezAvisada.add(f.sessao);
    this.d.log.info(`sessão ${f.sessao.slice(0, 8)}: espera a retomada ${outra.slice(0, 8)} terminar`);
    this.trocador.evento(
      "info",
      `A sessão ${f.sessao.slice(0, 8)} espera a vez: o Reveza retoma uma sessão sem tela por vez, e a ${outra.slice(0, 8)} ainda roda.`,
      { sessao: f.sessao },
    );
  }

  /** O mod disse de qual rotina (REVEZA_ROTINA) é a sessão: guarda quando ela apareceu pela primeira vez. */
  private verRotina(corpo: Record<string, unknown>): void {
    const rotina = rotinaValida(corpo.rotina);
    const sessao = sessaoValida(corpo.sessao);
    if (!rotina || !sessao) return;
    let vistas = this.rotinas.get(rotina);
    if (!vistas) {
      if (this.rotinas.size >= 100) this.rotinas.clear();
      vistas = new Map();
      this.rotinas.set(rotina, vistas);
    }
    if (vistas.has(sessao)) return;
    if (vistas.size >= 200) vistas.delete(vistas.keys().next().value!);
    vistas.set(sessao, this.d.relogio.agora());
  }

  /**
   * Da mesma rotina, só a passada mais nova volta; e nenhuma quando outra passada dela apareceu depois do corte (o
   * relógio da rotina já seguiu). 10/11/2026: uma troca reabriu 9 passadas antigas de uma rotina de 5 em 5 minutos, que
   * repetiram registros e gastaram crédito à toa.
   */
  private descartarSuperadas(): void {
    const porRotina = new Map<string, ItemFila[]>();
    for (const f of this.estado.fila) {
      if (f.tipo !== "headless" || f.estado !== "aguardando" || !f.rotina) continue;
      porRotina.set(f.rotina, [...(porRotina.get(f.rotina) ?? []), f]);
    }
    for (const [rotina, itens] of porRotina) {
      itens.sort((a, b) => b.em - a.em);
      const nova = itens[0]!;
      for (const f of itens.slice(1)) this.superada(f, `a passada mais nova da rotina ${rotina} é a ${nova.sessao.slice(0, 8)}`);
      const depois = [...(this.rotinas.get(rotina) ?? [])].find(([s, desde]) => s !== nova.sessao && desde > nova.em);
      if (depois) this.superada(nova, `outra passada da rotina ${rotina} (${depois[0].slice(0, 8)}) começou depois do corte`);
    }
  }

  private superada(f: ItemFila, motivo: string): void {
    f.estado = "descartada";
    this.d.log.info(`sessão ${f.sessao.slice(0, 8)}: não volta (${motivo})`);
    this.trocador.evento("info", `A sessão ${f.sessao.slice(0, 8)} não volta: ${motivo}.`, { sessao: f.sessao });
  }

  /**
   * Conversa de agente do OpenBot cortada pelo limite: o turno cortado fica cortado (o OpenBot só abre o programa do
   * agente quando chega mensagem ou rotina), e uma cópia aberta pelo Reveza trabalharia junto com a dele. A continuação
   * vai pelo próprio OpenBot, ao chat principal do agente, uma vez por corte: só se a conversa ainda parou no erro, se
   * o turno cortado não era uma mensagem automática que o remetente repete (retomar-ignorar.txt) e se ela é o chat
   * principal do agente agora (rodada de rotina fica com a próxima rodada). Uma por vez, espaçadas, e depois de dar
   * tempo de o processo da conversa reler o login.
   */
  private continuarNoOpenBot(f: ItemFila, t: number): void {
    const ob = this.d.openbot!;
    const curta = f.sessao.slice(0, 8);
    // a vez antes das leituras: as que esperam não releem a transcrição nem o banco a cada ciclo
    // depois da troca de quem ela usa: a principal, ou a trilha da empresa dela
    const trocadaEm = f.trilha ? (this.estado.trilhas?.[f.trilha]?.trocadaEm ?? 0) : this.estado.trocadaEm;
    if (this.openbotEmVoo || t - this.openbotUltima < OPENBOT_INTERVALO_S || t - trocadaEm < OPENBOT_APOS_TROCA_S) return;
    const parou = parouNoErro(this.d.c.projetos, f.sessao);
    if (parou === false) {
      f.estado = "retomada";
      this.trocador.evento("retomada", `A conversa ${curta} do OpenBot já voltou a trabalhar depois do corte; o Reveza não mandou nada.`, { sessao: f.sessao });
      return;
    }
    if (parou === null) {
      f.estado = "descartada";
      this.d.log.info(`sessão ${curta}: do OpenBot, sem o erro do limite na transcrição; não mando continuar`);
      return;
    }
    const pedido = pedidoDoTexto(ultimoPedido(this.d.c.projetos, f.sessao) ?? "");
    const automatica = lerIgnorar(path.join(this.d.c.base, "retomar-ignorar.txt")).find((m) => pedido.startsWith(m));
    if (automatica) {
      f.estado = "descartada";
      this.trocador.evento(
        "info",
        `O turno cortado da conversa ${curta} do OpenBot era uma mensagem automática que o remetente repete sozinho; o Reveza não a continua.`,
        { sessao: f.sessao },
      );
      return;
    }
    const agente = ob.chatPrincipal(f.sessao);
    if (!agente) {
      f.estado = "descartada";
      this.trocador.evento(
        "info",
        `A conversa ${curta} do OpenBot não é o chat principal de um agente agora (rodada de rotina ou conversa antiga): a próxima rodada cuida dela.`,
        { sessao: f.sessao },
      );
      return;
    }
    f.estado = "retomada";
    this.openbotUltima = t;
    const hora = horaLocal(f.em);
    if (this.d.sombra) {
      this.d.log.faria(`mandar o agente ${agente} do OpenBot continuar a conversa ${curta}`);
      return;
    }
    this.openbotEmVoo = f.sessao;
    const texto = t_(
      `[Reveza] A conta do Claude bateu o limite de uso às ${hora}, no meio da sua última tarefa, e o crédito voltou. Continue de onde parou. O que dependia de resposta ou aprovação de alguém continua esperando. Se nada ficou pela metade, responda só "nada pendente".`,
      `[Reveza] The Claude account hit its usage limit at ${hora}, in the middle of your last task, and credit is back. Continue where you left off. Anything that was waiting for someone's reply or approval is still waiting. If nothing was left half done, reply only "nothing pending".`,
    );
    this.fundo(
      (async () => {
        const codigo = await ob.continuar(agente, texto, `reveza-${f.sessao}-${f.em}`).catch(() => 1);
        this.openbotEmVoo = null;
        if (codigo === 0) {
          this.trocador.evento("retomada", `Mandei o agente ${agente} do OpenBot continuar a conversa ${curta}, cortada pelo limite às ${hora}.`, { sessao: f.sessao });
        } else {
          this.trocador.evento(
            "erro",
            `Não consegui mandar o agente ${agente} do OpenBot continuar a conversa ${curta}: ${OPENBOT_CODIGOS[codigo] ?? `o comando do OpenBot saiu com ${codigo}`}.`,
            { sessao: f.sessao },
          );
        }
        this.salvar();
      })(),
    );
  }

  /**
   * Retoma a sessão na pasta em que ela rodou, lida da transcrição que o próprio assistente gravou: a pasta que veio
   * pela ponte local não vale (qualquer programa do computador fala com a ponte). Devolve a pasta, `programa` quando a
   * conversa é de outro programa (ele a reabre sozinho; uma segunda cópia trabalharia junto com a dele e responderia
   * para o Reveza, não para quem conversa), `vivo` quando a conversa ainda tem processo neste computador (outra cópia
   * faria o mesmo trabalho duas vezes), `sozinha` quando ela esperou o processo sair (`adiada`) e ele seguiu na conta
   * nova até o fim, sem parar no limite, ou null sem a transcrição ou sem a pasta em que ela rodava.
   */
  private retomar(
    sessao: string,
    adiada = false,
    jaLida?: SessaoLida | null,
    rotina?: string,
    empresa?: string,
  ): { cwd: string } | { programa: string } | { vivo: number } | { sozinha: true } | { semConta: true; empresa?: string } | null {
    const lida = jaLida === undefined ? lerSessao(this.d.c.projetos, sessao, this.d.c.home) : jaLida;
    if (!lida) {
      // sem arquivo não há o que retomar (conversa aberta sem gravar, ou parada antes da primeira gravação): não é defeito
      if (temTranscricao(this.d.c.projetos, sessao)) this.d.log.erro(`sessão ${sessao.slice(0, 8)}: a transcrição não diz em que pasta ela rodou; não retomo`);
      else this.d.log.info(`sessão ${sessao.slice(0, 8)}: o Claude Code não gravou a conversa neste computador; não há o que retomar`);
      return null;
    }
    if (!fs.existsSync(lida.cwd)) {
      this.d.log.erro(`sessão ${sessao.slice(0, 8)}: a pasta em que ela rodava não existe mais; não retomo`);
      return null;
    }
    if (lida.programa) {
      this.d.log.info(`sessão ${sessao.slice(0, 8)}: é do ${lida.programa}, que a reabre sozinho; não abro outra cópia`);
      return { programa: lida.programa };
    }
    const vivo = this.d.cli.sessaoViva(sessao, this.d.c.projetos);
    if (vivo !== null) return { vivo };
    // esperou o processo sair: se a última resposta não é o erro do limite, ele seguiu na conta nova e terminou
    if (adiada && parouNoErro(this.d.c.projetos, sessao) === false) {
      this.d.log.info(`sessão ${sessao.slice(0, 8)}: seguiu sozinha na conta nova depois do limite; não reabro`);
      return { sozinha: true };
    }
    const cwd = lida.cwd;
    // sessão de empresa separada: volta na trilha dela; trilha que sumiu daqui (empresa desligada) volta na principal
    const t = empresa ? this.estado.trilhas?.[empresa] : undefined;
    const destino: DestinoRetomada = this.trilhas ? this.trilhas.retomada(cwd, empresa) : t?.conta ? { trilha: { pasta: t.pasta, empresa: t.empresa } } : {};
    // só as contas dela (vale pela pasta, mesmo se parou no login da principal): espera na fila, nunca volta em outra
    if ("espera" in destino) {
      if (!this.semContaAvisada.has(sessao)) {
        this.semContaAvisada.add(sessao);
        this.d.log.info(
          destino.empresa
            ? `sessão ${sessao.slice(0, 8)}: a conta do projeto dela não está livre; fica na fila`
            : `sessão ${sessao.slice(0, 8)}: o projeto dela ainda não se sabe (regras da nuvem ou pastas do OpenBot por ler); fica na fila`,
        );
      }
      this.confirmarTravaERetomar(sessao, destino.empresa);
      return destino.empresa ? { semConta: true, empresa: destino.empresa } : { semConta: true };
    }
    this.semContaAvisada.delete(sessao);
    const trilha = destino.trilha;
    if (empresa && !trilha) this.d.log.info(`sessão ${sessao.slice(0, 8)}: a trilha dela está sem conta; volta na principal`);
    if (this.d.sombra) {
      this.d.log.faria(`retomar a sessão ${sessao.slice(0, 8)}`);
      return { cwd };
    }
    fs.mkdirSync(this.d.c.logs, { recursive: true, mode: 0o700 });
    const fd = fs.openSync(path.join(this.d.c.logs, `retomada-${sessao.slice(0, 40)}.log`), "a", 0o600);
    try {
      const pid = this.d.cli.retomar(sessao, cwd, "A conta anterior bateu o limite de uso e o Reveza trocou de conta. Continue a tarefa de onde parou.", fd, rotina, trilha);
      // voltou no login da principal por ser a conta dela: a conta em uso fica presa enquanto este processo viver
      if (destino.principalDe && typeof pid === "number") {
        this.trilhas?.anotarPrincipal(destino.principalDe, pid);
        if (this.trilhas) this.fundo(this.trilhas.segurarPrincipal());
      } else if (trilha && typeof pid === "number") {
        this.trilhas?.anotarRetomada(trilha.empresa, pid);
      }
    } finally {
      fs.closeSync(fd);
    }
    return { cwd };
  }

  // ------------------------------------------------------------------------------------------------ nuvem

  /**
   * A chave deste computador é a da instalação? A primeira chave registra a impressão. Confere a cada busca (a impressão
   * vem na configuração): com outra chave, este computador não responde a pedido de ligação (passaria adiante uma chave
   * que divide o cofre) e não cifra login nenhum para o cofre (quem trocou a impressão no banco leria o que ele mandasse).
   */
  private async conferirImpressao(nuvem: Nuvem, config: Record<string, unknown> | null | undefined): Promise<void> {
    if (!this.chave) return;
    const minha = impressaoDaChave(this.chave);
    let daNuvem = typeof config?.cofre_impressao === "string" ? config.cofre_impressao : null;
    if (!daNuvem && !this.impressaoConferida) daNuvem = await nuvem.cofreImpressao(minha).catch(() => null);
    if (!daNuvem) return;
    this.impressaoConferida = true;
    const antes = this.chaveDaInstalacao;
    this.chaveDaInstalacao = daNuvem === minha;
    if (!this.chaveDaInstalacao && antes !== false) {
      this.trocador.evento(
        "erro",
        "A chave do cofre deste computador não é a da instalação (a impressão na nuvem é outra): este computador parou de mandar login para o cofre. Se você não religou a instalação, alguém mexeu direto no banco; confira e ligue este computador de novo com `reveza ligar`.",
        { motivo: "impressao_diferente" },
      );
    }
  }

  /** A chave do cofre pode chegar depois de o agente ligar (`reveza ligar` roda em outro processo). */
  private async recarregarChave(): Promise<void> {
    if (this.chave || this.d.relogio.agora() - this.chaveLidaEm < 60) return;
    this.chaveLidaEm = this.d.relogio.agora();
    const k = await this.d.guarda.ler(SEGREDO_COFRE).catch(() => null);
    const b = k ? Buffer.from(k, "base64") : null;
    if (b && b.length === 32) {
      this.chave = b;
      this.d.log.info("chave do cofre carregada");
    }
  }

  async busca(): Promise<void> {
    const nuvem = this.d.nuvem;
    if (!nuvem || !this.posse || this.emBusca) return;
    this.emBusca = true;
    let respondeu = false;
    try {
      await this.recarregarChave();
      if (!this.estado.nuvem.computadorId) {
        const r = await nuvem.registrar(os.hostname().slice(0, 60), this.d.sistema, VERSAO);
        this.estado.nuvem.computadorId = r.computador_id;
        this.salvar();
      }
      let diagnostico: Record<string, unknown> | null = null;
      const pendente = this.diagnosticoParaMandar;
      if (pendente) {
        diagnostico = pendente;
        this.diagnosticoEm = this.d.relogio.agora();
      } else if (this.d.diagnostico && this.d.relogio.agora() - this.diagnosticoEm > 600) {
        this.diagnosticoEm = this.d.relogio.agora();
        diagnostico = await this.d.diagnostico().catch(() => null);
      }
      const ativa = this.estado.ativa ? this.estado.contas[this.estado.ativa] : null;
      const inicio = Date.now();
      const pedidaEm = this.d.relogio.agora();
      const r = await nuvem.ola(VERSAO, diagnostico, ativa?.email ?? null, ativa?.orgUuid ?? null, this.provedores());
      respondeu = true;
      this.ultimaBuscaMs = Date.now() - inicio;
      // só sai da fila depois de a nuvem receber (sem rede, vai na busca seguinte)
      if (pendente && this.diagnosticoParaMandar === pendente) this.diagnosticoParaMandar = null;
      if (r.computador_id && r.computador_id !== this.estado.nuvem.computadorId) this.estado.nuvem.computadorId = r.computador_id;
      if (this.online === false) this.d.log.info("nuvem de volta");
      this.online = true;
      this.semEntrar = null;
      this.ultimaFalhaNuvem = null;
      // a busca renova na nuvem a posse de uso da conta atribuída, de cada provedor
      this.posse.usoRenovado(r.atribuicao?.conta_id, pedidaEm);
      this.posseAgy?.usoRenovado(r.atribuicao_agy?.conta_id, pedidaEm);
      this.configNuvem = r.config ?? {};
      await this.vigiarAtualizacao();
      this.fundo(this.conferirVersaoNova());
      this.acompanharCalma();
      // a ordem: a nuvem já está na versão nova; funções e painel (atualização completa) antes do programa daqui
      await this.talvezPublicar();
      await this.talvezAtualizarSozinho();
      if (!this.d.sombra) this.aplicarConfig(r.config);
      this.aplicarAssistente();
      this.talvezAtualizarAssistente();
      await this.conferirImpressao(nuvem, r.config);
      this.talvezTreinar();
      this.estado.nuvem.atribuicaoConta = r.atribuicao?.conta_id ?? null;
      this.ultimaAtribuicao = r.atribuicao?.conta_id ? r.atribuicao : null;
      // A atribuição do agy (v3): nuvem de antes dela nem manda o campo, e o estado segue sem ela (ciclo local).
      if (r.atribuicao_agy !== undefined) this.estado.nuvem.atribuicaoContaAgy = r.atribuicao_agy?.conta_id ?? null;
      if (r.ligacao_pendente && !this.ligacaoAvisada) {
        this.ligacaoAvisada = true;
        this.d.log.info("há uma frase de emergência aberta (6 palavras, válida por 10 minutos)");
      } else if (!r.ligacao_pendente) this.ligacaoAvisada = false;
      if (!this.d.sombra) {
        await this.limparPossesAntigas();
        await this.registrarPendentes();
        await this.registrarEsperando();
        await this.reconciliarContas();
        await this.informarLogins();
        await this.garantirPosseDaAtiva();
        // Com um login do agy aberto (v4), o arquivo ativo dele não é o login da conta ativa: a posse dela,
        // a subida do login dela ao cofre e a troca pela atribuição esperam o login terminar e restaurar.
        if (!this.loginsAgy.emAndamento() && this.temAgy()) await this.garantirPosseDaAtivaAgy();
        await this.posse.processarSaidas();
        await this.posse.subirAtivaSePreciso();
        if (this.posseAgy) {
          await this.posseAgy.processarSaidas();
          if (!this.loginsAgy.emAndamento()) await this.posseAgy.subirAtivaSePreciso();
        }
      }
      if (!this.d.sombra) this.anotarDaNuvem(r.atribuicao, r.enxugar === true);
      // A troca que para num erro não segura o resto da busca (a posse das contas dos projetos, os comandos, o relato de
      // uso): o erro sai no fim (0.31.0).
      let falha: { erro: unknown } | null = null;
      const noFim = (erro: unknown) => void (falha ??= { erro });
      if (r.atribuicao) await this.aplicarAtribuicao(r.atribuicao).catch(noFim);
      // o login guardado (0.32.0), com a conta em uso já certa; desligado e sem nada guardado, não faz nada
      await this.loginGuardado?.passo(true);
      if (r.atribuicao_agy && !this.loginsAgy.emAndamento()) await this.aplicarAtribuicaoAgy(r.atribuicao_agy).catch(noFim);
      if (this.trilhas) {
        // a principal já está certa: a falha de uma trilha não segura o resto da busca
        this.trilhas.ligadas = r.trilhas === true;
        await this.trilhas.busca().catch((e: Error) => this.d.log.erro(`trilhas: ${e.message}`));
      }
      // a prioridade por projeto (0.22.4): no máximo a cada minuto, solta (a chamada pode levar os 30 s do prazo e não
      // pode segurar a busca); a falha vale a última lista
      if (this.prioridades) this.fundo(this.prioridades.ler());
      // a leitura da nuvem das contas que estão com outro computador (0.25.1): só para mostrar, solta pelo mesmo motivo
      if (this.usoDaNuvem) this.fundo(this.usoDaNuvem.ler());
      // a data em que cada login acaba (0.34.0): só lê o chaveiro de conta cujo login mudou, e solta pelo mesmo motivo
      if (this.prazoDoLogin) this.fundo(this.prazoDoLogin.passo());
      for (const cmd of r.comandos) await this.comando(cmd.id);
      await this.vigiarLigacoes(r.ligacoes ?? []);
      if (!this.d.sombra) await this.esquecerRemovidas();
      await this.relatarUso();
      this.vigiarLeituraDaAtiva();
      if (falha) throw (falha as { erro: unknown }).erro;
    } catch (e) {
      const msg = (e as Error).message;
      if (this.online !== false || this.ultimaFalhaNuvem !== msg) this.d.log.erro(`nuvem: ${msg}; mantenho a conta atual e tento de novo`);
      // o login que não passa é estar sem a nuvem, mesmo com ela no ar (0.34.6): o status dizia "online" sem nada funcionar
      const codigo = e instanceof ErroNuvem ? e.codigo : undefined;
      this.semEntrar = codigo === LOGIN_BARRADO ? "barrado" : codigo === LOGIN_RECUSADO || (codigo === "42501" && !respondeu) ? "recusado" : null;
      this.online = e instanceof ErroNuvem && !e.semRede && !this.semEntrar;
      this.ultimaFalhaNuvem = msg;
      // sem a nuvem, o login guardado ainda se renova, se a marca dele estiver baixa
      await this.loginGuardado?.passo(false);
    } finally {
      this.emBusca = false;
    }
  }

  /** Quando o agente leu as contas removidas pela última vez (epoch em segundos). */
  private removidasLidasEm = 0;
  /** As removidas cuja pasta não saiu do disco, já no registro. */
  private naoSairam = new Set<string>();

  /**
   * Contas removidas pelo painel (0.12.0): o login delas que este computador guarda é apagado. De 5 em 5 minutos, para
   * o computador que estava desligado na hora também limpar; a conta em uso fica até a troca que a nuvem fez antes. Cada uma
   * sai pelo Trocador do assistente dela: a do agy saía da lista com o login no disco, e o evento dizia que não (0.33.6).
   */
  async esquecerRemovidas(ja = false): Promise<void> {
    const nuvem = this.d.nuvem;
    const t = this.d.relogio.agora();
    if (!nuvem || !this.posse || this.d.sombra || (!ja && t - this.removidasLidasEm < REMOVIDAS_S)) return;
    this.removidasLidasEm = t;
    // nuvem de antes da 0031 não tem a função: fica para a próxima volta
    const lista = await nuvem.contasRemovidas().catch(() => null);
    for (const r of lista ?? []) {
      const id = this.posse.porContaId(r.conta_id);
      const c = id ? this.estado.contas[id] : undefined;
      const agy = !!c && provedorDe(c) === "agy";
      const trocador = agy ? this.trocadorAgy : this.trocador;
      if (id && id === trocador.ativaAtual) continue;
      // o login que espera por ela sai também: senão a conta removida voltaria sozinha, minutos ou horas depois (0.33.3)
      const espera = this.logins.daConta(id, r.conta_id);
      const esperaAgy = this.loginsAgy.daConta(r.conta_id, agy ? c.email : null);
      // null: a pasta dela não saiu do disco (no Windows, outro programa com ela aberta). Ela se repete na próxima volta, e não
      // segura as outras nem o fim dos logins, que vem depois disto (0.33.5)
      let saiu: boolean | null = true;
      if (id)
        saiu = await trocador.esquecer(id).catch((erro: Error) => {
          if (!this.naoSairam.has(id)) this.d.log.erro(`a conta ${c?.email ?? id}, removida no painel, ainda não saiu daqui: ${erro.message}; tento de novo a cada volta`);
          this.naoSairam.add(id);
          return null;
        });
      if (saiu === false) continue;
      if (id && saiu) {
        this.naoSairam.delete(id);
        (agy ? this.posseAgy : this.posse)?.esquecer(id);
      }
      for (const l of espera) this.logins.cancelar(l.id);
      for (const l of esperaAgy) this.loginsAgy.cancelar(l.id);
    }
  }

  /** Os logins à espera (0.33.3; os do agy, 0.33.5). As contas removidas vêm antes: a que saiu há um minuto não volta por um deles. */
  private async conferirLogins(): Promise<void> {
    if (this.logins.esperando() || this.loginsAgy.esperando()) await this.esquecerRemovidas(true);
    await Promise.all([this.loginsAgy.conferirDeNovo(), this.logins.conferirDeNovo()]);
  }

  /** O settings.json do usuário no assistente: onde o agente escreve o resumo, o modelo e a atualização automática. */
  arquivoSettings(): string {
    return path.join(this.d.c.principalDir, "settings.json");
  }

  /**
   * A escolha da instalação para o assistente de código (assistente.ts): "só pelo painel" desliga a atualização
   * automática dele; as outras a devolvem (só o que o agente escreveu). Confere na hora em que a escolha muda e de 10 em
   * 10 minutos (a pessoa pode ter mexido no arquivo). Em modo sombra não mexe em nada.
   */
  aplicarAssistente(): void {
    if (this.d.sombra) return;
    const modo = modoAssistente(this.configNuvem.assistente_atualizar);
    const t = this.d.relogio.agora();
    if (modo === this.assistenteModoAplicado && t - this.assistenteAplicadoEm < 600) return;
    this.assistenteModoAplicado = modo;
    this.assistenteAplicadoEm = t;
    const antes = this.estado.assistenteDesligouAuto === true;
    try {
      const r = aplicarAutoUpdater(this.arquivoSettings(), modo === "manual", antes);
      if (r.daPessoa && antes) this.d.log.info("assistente de código: o DISABLE_AUTOUPDATER foi mudado à mão; o agente não mexe mais nele");
      if (r.mudou) {
        this.d.log.info(
          r.escrito
            ? "assistente de código: atualização automática desligada (escolha do painel: só pelo painel)"
            : "assistente de código: atualização automática devolvida ao assistente",
        );
      }
      if (r.escrito !== antes) {
        this.estado.assistenteDesligouAuto = r.escrito;
        this.salvar();
      }
    } catch (e) {
      this.d.log.erro(`assistente de código: ${(e as Error).message}`);
    }
  }

  /**
   * Escolha "sempre a mais nova": o `claude update` de 6 em 6 horas, num momento calmo, fora de uma atualização ou
   * publicação do próprio Reveza. Roda solto (pode levar minutos) e nunca dois ao mesmo tempo.
   */
  talvezAtualizarAssistente(): void {
    if (this.d.sombra || this.assistenteAtualizando || this.publicando) return;
    if (modoAssistente(this.configNuvem.assistente_atualizar) !== "sozinho") return;
    const t = this.d.relogio.agora();
    if (t - (this.estado.assistenteConferidoEm ?? 0) < ASSISTENTE_CONFERIR_S) return;
    if (this.atualizacaoPendente() || !this.momentoCalmo()) return;
    this.estado.assistenteConferidoEm = t;
    this.salvar();
    this.fundo(this.atualizarAssistente(true));
  }

  private treinando = false;

  /**
   * O treino de troca (0.24.0): uma vez por dia, num momento calmo, fora de uma atualização. Roda solto e nunca dois ao
   * mesmo tempo; a hora vai ao estado antes de começar (um treino que trava não se repete em laço). O resultado vai ao
   * painel no diagnóstico (a conferência periódica só lê o último).
   */
  talvezTreinar(): void {
    const treino = this.d.treino;
    if (!treino || this.treinando) return;
    const t = this.d.relogio.agora();
    if (t - (this.estado.treinoEm ?? 0) < TREINO_S) return;
    if (this.atualizacaoPendente() || !this.momentoCalmo()) return;
    this.estado.treinoEm = t;
    this.salvar();
    this.treinando = true;
    this.fundo(
      treino()
        .catch((e) => treinoQuebrou(e, this.d.relogio.agora()))
        .then((c) => {
          this.estado.treinoUltimo = c;
          this.salvar();
          if (c.situacao !== "ok") this.d.log.info(`treino de troca: ${c.situacao}: ${c.detalhe}`);
        })
        .finally(() => {
          this.treinando = false;
        }),
    );
  }

  /** O último treino de troca (null: ainda não houve). */
  ultimoTreino(): Conferencia | null {
    return this.estado.treinoUltimo ?? null;
  }

  private procurando: Promise<void> | null = null;

  /**
   * A busca de segredo nos registros (0.34.7): uma vez por dia, com nuvem ou sem, e de hora em hora enquanto houver
   * aviso (quem limpou não espera um dia para ele sair). Não espera momento calmo: com as sessões sempre abertas ele
   * pode não chegar, e a busca só lê, aos pedaços. Só não começa com o agente acabando de subir nem numa atualização.
   */
  talvezConferirRegistros(): void {
    if (!this.d.registros || this.procurando) return;
    const t = this.d.relogio.agora();
    // o relógio pode voltar no tempo: com a hora guardada no futuro, a busca nunca mais viria
    const faz = (desde: number, s: number) => t < desde || t - desde >= s;
    if (!faz(this.iniciadoEm, REGISTROS_DEPOIS_DE_SUBIR_S) || this.atualizacaoPendente()) return;
    if (!faz(this.estado.registrosEm ?? 0, this.estado.registrosUltimo?.situacao === "aviso" ? PROCURAR_COM_ACHADO_S : PROCURAR_S)) return;
    this.fundo(this.conferirRegistros());
  }

  /** Procura agora; com uma busca já em andamento, espera por ela. Nunca lança. */
  conferirRegistros(): Promise<void> {
    if (this.procurando) return this.procurando;
    const procurar = this.d.registros;
    if (!procurar) return Promise.resolve();
    // a hora vai ao estado antes de começar: uma busca que derruba o agente não se repete em laço
    this.estado.registrosEm = this.d.relogio.agora();
    this.salvar();
    this.procurando = procurar()
      .catch(() => registrosQuebraram())
      .then((c) => {
        this.estado.registrosUltimo = c;
        this.salvar();
        if (c.situacao !== "ok") this.d.log.info(`registros: ${c.detalhe}`);
      })
      .finally(() => {
        this.procurando = null;
      });
    return this.procurando;
  }

  /** Para o pedido do painel, que segura a busca na nuvem: espera pouco. A que demora mais segue, e o resultado vai no diagnóstico seguinte. */
  private registrosAgora(): Promise<void> {
    const busca = this.conferirRegistros();
    this.fundo(busca);
    return new Promise((pronto) => {
      const limite = this.d.relogio.agendar(pronto, REGISTROS_ESPERA_MS);
      void busca.then(() => (limite.cancelar(), pronto()));
    });
  }

  /** O resultado da última busca nos registros (null: ainda não houve). */
  ultimosRegistros(): Conferencia | null {
    return this.estado.registrosUltimo ?? null;
  }

  /**
   * Roda o `claude update` e guarda o resultado, que vai ao painel no diagnóstico. Nunca dois ao mesmo tempo. `alvo`: a
   * versão que o painel pediu (a do computador mais adiantado); sem chegar nela, o resultado diz onde parou.
   */
  async atualizarAssistente(sozinho: boolean, alvo?: string): Promise<UltimaAtualizacaoAssistente | null> {
    if (this.assistenteAtualizando) return null;
    this.assistenteAtualizando = true;
    try {
      const de = await this.d.cli.versao().catch(() => null);
      const r = await this.d.cli.atualizar(alvo).catch((e: Error) => ({ codigo: -1, saida: "", erro: e.message }));
      const para = await this.d.cli.versao().catch(() => null);
      const longe = !!alvo && para !== null && compararVersao(para, alvo) < 0;
      const ok = r.codigo === 0 && para !== null && !longe;
      const ultima: UltimaAtualizacaoAssistente = { em: this.d.relogio.agora(), ok, de, para, sozinho, ...(alvo ? { alvo } : {}) };
      if (!ok) ultima.erro = r.codigo === 0 && longe ? `não chegou na ${alvo}: ficou na ${para}` : erroDoUpdate(r.saida, r.erro, r.codigo);
      this.estado.assistenteUltima = ultima;
      this.salvar();
      if (!ok) this.d.log.erro(`assistente de código: o claude update não deu (${ultima.erro})`);
      else if (de !== para) this.d.log.info(`assistente de código: de ${de ?? "?"} para ${para}${sozinho ? " (sozinho)" : " (pedido do painel)"}`);
      else if (!sozinho) this.d.log.info(`assistente de código: já estava na mais nova (${para})`);
      // o painel vê a versão nova na busca seguinte, sem esperar a conferência de 10 em 10 minutos
      if (this.d.diagnostico) this.diagnosticoParaMandar = await this.d.diagnostico().catch(() => null);
      return ultima;
    } finally {
      this.assistenteAtualizando = false;
    }
  }

  /** O que o painel mostra do assistente de código deste computador (vai no diagnóstico, ao lado da versão). */
  infoAssistente(): Record<string, unknown> {
    const u = this.estado.assistenteUltima;
    return {
      modo: modoAssistente(this.configNuvem.assistente_atualizar),
      autoDesligado: autoDesligado(this.arquivoSettings(), this.estado.assistenteDesligouAuto === true),
      atualizando: this.assistenteAtualizando,
      // 0.12.0: o pedido do painel pode levar a versão a alcançar ({ assistente: true, versao })
      paraVersao: true,
      ultima: u
        ? {
            em: new Date(u.em * 1000).toISOString(),
            ok: u.ok,
            de: u.de,
            para: u.para,
            sozinho: u.sozinho,
            ...(u.alvo ? { alvo: u.alvo } : {}),
            ...(u.erro ? { erro: u.erro } : {}),
          }
        : null,
    };
  }

  aplicarConfig(cfg: Record<string, unknown>): void {
    const k = this.estado.config;
    const num = (v: unknown, min: number, max: number) => (typeof v === "number" && v >= min && v <= max ? v : null);
    if (typeof cfg.auto === "boolean") k.auto = cfg.auto;
    if (cfg.modo === "limite" || cfg.modo === "limiar" || cfg.modo === "rodizio") k.modo = cfg.modo as Modo;
    k.aviso = num(cfg.aviso, 1, 100) ?? k.aviso;
    k.troca = num(cfg.troca, 1, 100) ?? k.troca;
    k.intervaloS = num(cfg.intervalo_s, 2, 60) ?? k.intervaloS;
    k.esperaEntreTrocasS = num(cfg.espera_entre_trocas_s, 0, 3600) ?? k.esperaEntreTrocasS;
    k.rodizio.minutos = num(cfg.rodizio_minutos, 15, 480) ?? k.rodizio.minutos;
    if (cfg.rodizio_ordem === "aleatoria" || cfg.rodizio_ordem === "menor_uso") k.rodizio.ordem = cfg.rodizio_ordem;
    if (typeof cfg.retomar_terminal === "boolean") k.retomarHeadless = cfg.retomar_terminal;
    if (typeof cfg.criticas === "boolean") k.criticas = cfg.criticas;
    k.criticasGatilho = gatilhoValido(cfg.criticas_gatilho) ?? k.criticasGatilho;
    // usar primeiro a conta que vai renovar (0.22.3): com nuvem quem escolhe é a nuvem; aqui só para a linha de comando
    // mostrar o que vale. A nuvem manda só as linhas que existem: sem a chave, o de fábrica (não o ligado antes sem nuvem).
    if (typeof cfg.aproveitar_vencer === "boolean") k.aproveitarVencer = cfg.aproveitar_vencer;
    else if (!("aproveitar_vencer" in cfg)) k.aproveitarVencer = false;
    if (!("aproveitar_horas" in cfg)) k.aproveitarHoras = 48;
    else k.aproveitarHoras = horasDoAproveitar(cfg.aproveitar_horas) ?? k.aproveitarHoras;
    // prioridade por projeto (0.22.4): ausente (nuvem antes da 0052) ou gravado por fora: o de fábrica
    k.prioridadeGatilho = gatilhoPrioridade(cfg.prioridade_gatilho);
    // ceder a conta com o computador fora do ar (0.32.0): só o verdadeiro liga
    if (cfg.ceder_dormindo === true) k.cederDormindo = true;
    else delete k.cederDormindo;
  }

  /** A espera dos projetos de prioridade baixa agora; null sem nenhum projeto baixa neste computador. */
  private situacaoPrioridade(t: number): { segurar: boolean; gatilho: number } | null {
    if (this.prioridades?.temBaixa() !== true) return null;
    const gatilho = gatilhoPrioridade(this.estado.config.prioridadeGatilho);
    return { segurar: !folgaAbaixo(this.estado, t, gatilho), gatilho };
  }

  /** Se as sessões de projeto baixa estavam em espera pelo gatilho B na última volta (null: ainda não olhado). */
  private segurandoBaixa: boolean | null = null;

  /**
   * Prioridade por projeto (prioridade.ts): a espera das sessões de projeto baixa pelo gatilho B começa ou acaba. Só com
   * algum projeto baixa neste computador; a espera pelo gatilho das críticas já tem o evento delas.
   */
  vigiarPrioridade(t: number): void {
    const s = this.situacaoPrioridade(t);
    const b = gatilhoPrioridade(this.estado.config.prioridadeGatilho);
    const segurar = s?.segurar === true;
    const antes = this.segurandoBaixa;
    this.segurandoBaixa = segurar;
    if (antes === null ? !segurar : antes === segurar) return;
    if (segurar) {
      this.trocador.evento(
        "aviso",
        t_(
          `Nenhuma conta com folga abaixo de ${b}%: as sessões dos projetos de prioridade baixa ficam em espera.`,
          `No account has headroom below ${b}%: sessions of low priority projects are on hold.`,
        ),
        { prioridade: "segurando", gatilho: b },
      );
    } else {
      this.registrarEvento(
        "info",
        t_("As sessões dos projetos de prioridade baixa voltaram.", "Sessions of low priority projects are back."),
        { prioridade: "liberadas" },
      );
    }
  }

  /**
   * O campo `criticas` da resposta à sessão que perguntou com a pasta dela (0.22.4). Sem a consulta, sem a lista ou com
   * a lista vazia: o de antes (a situação das críticas, só com elas ligadas).
   */
  private criticasDaSessao(consulta: ConsultaAtiva | null, t: number) {
    const pr = this.prioridades;
    if (!consulta || !pr || pr.vazia()) return situacaoCriticas(this.estado, t);
    const k = this.estado.config;
    try {
      return esperaPorPrioridade(pr.de(consulta.cwd), {
        criticas: k.criticas === true,
        gatilhoCriticas: gatilhoValido(k.criticasGatilho) ?? GATILHO_CRITICAS_PADRAO,
        gatilhoPrioridade: gatilhoPrioridade(k.prioridadeGatilho),
        folgaAbaixo: (x) => folgaAbaixo(this.estado, t, x),
        marcada: sessaoCritica(this.estado, consulta.sessao),
      });
    } catch (e) {
      // a leitura da conta em uso nunca cai por causa da prioridade: a sessão recebe a resposta de antes
      if (!this.avisouErroPrioridade) this.d.log.erro(`prioridade por projeto: ${(e as Error).message}; a sessão recebe a resposta de antes`);
      this.avisouErroPrioridade = true;
      return situacaoCriticas(this.estado, t);
    }
  }

  /** O erro ao montar a espera pela prioridade já foi registrado (uma vez por vida do serviço). */
  private avisouErroPrioridade = false;

  /** Se as sessões comuns estavam em espera na última volta (null: ainda não olhado desde que o agente subiu). */
  private segurandoComuns: boolean | null = null;

  /**
   * Sessões críticas (criticas.ts): a espera das comuns começa ou acaba. O evento fica no log e no painel; o mod de cada
   * sessão lê a situação pela ponte.
   */
  vigiarCriticas(t: number): void {
    const s = situacaoCriticas(this.estado, t);
    const segurar = s?.segurar === true;
    const antes = this.segurandoComuns;
    this.segurandoComuns = segurar;
    if (antes === null ? !segurar : antes === segurar) return;
    if (segurar) {
      this.trocador.evento(
        "aviso",
        `Nenhuma conta com folga abaixo de ${s!.gatilho}%: as sessões comuns ficam em espera e só as críticas seguem.`,
        { criticas: "segurando", gatilho: s!.gatilho },
      );
    } else {
      this.registrarEvento("info", "Uma conta voltou a ter folga: as sessões comuns voltaram.", { criticas: "liberadas" });
    }
  }

  /**
   * Primeira conversa com a nuvem depois de ligar: posse que ficou de antes (o agente caiu com uma conta parada na
   * mão) volta ao cofre com a cópia daqui e é solta; senão a nuvem renovaria essa posse para sempre a cada busca.
   */
  private async limparPossesAntigas(): Promise<void> {
    const t = this.d.relogio.agora();
    if (this.possesLimpas && (!this.faxina.size || t < this.faxinaEm)) return;
    if (!this.possesLimpas) {
      this.possesLimpas = true;
      // as que estavam saindo quando o agente parou voltam à lista de saída, que pede a posse de verdade (0.22.2)
      this.posse!.retomarSaidas();
      this.posseAgy?.retomarSaidas();
      // provedor: os dois (cada conta com a posse do provedor dela)
      this.faxina = new Set(Object.values(this.estado.contas).filter((c) => c.contaId).map((c) => c.id));
      this.faxinaAte = t + FAXINA_ATE_S;
    }
    // não há mais o que soltar, e o login que não subiu sobe pela leitura das contas paradas
    if (t >= this.faxinaAte) return this.faxina.clear();
    for (const id of [...this.faxina]) {
      const c = this.estado.contas[id];
      const posse = c && provedorDe(c) === "agy" ? this.posseAgy : this.posse;
      // a conta em uso, a de uma trilha (0.18.0), que a busca das trilhas retoma, e o login próprio (0.28.0), sem posse
      const fica = !c || !posse || c.proprio || id === this.estado.ativa || id === this.estado.ativaAgy || this.trocador.trilhaDe(id);
      const certa = fica || (await posse.limparDeAntes(id));
      this.faxina.delete(id);
      // a que caiu por rede vai para o fim da fila, e as outras não esperam por ela
      if (!certa) this.faxina.add(id);
      if (this.d.relogio.agora() - t >= FAXINA_PASSADA_S) break;
    }
    // contado do fim: a passada que demorou não emenda na seguinte
    this.faxinaEm = this.d.relogio.agora() + FAXINA_DE_NOVO_S;
  }

  /** Conta com login aqui e ainda fora da nuvem (a nuvem estava fora quando ela apareceu): tenta de 5 em 5 min. */
  private async registrarPendentes(): Promise<void> {
    if (!this.chave) return;
    const t = this.d.relogio.agora();
    // provedor: os dois (registrarNaNuvem usa a posse do provedor da conta)
    for (const c of Object.values(this.estado.contas)) {
      // o login próprio que nunca chegou à nuvem (0.28.0): sem a linha dele lá, o painel não deixa escolher a conta aqui
      const proprioPendente = c.proprio === true && !!c.contaId && c.versaoProprio == null;
      if ((c.contaId && !proprioPendente) || c.precisaLogin || t - (this.registroTentado.get(c.id) ?? 0) < 300) continue;
      this.registroTentado.set(c.id, t);
      if (await this.registrarNaNuvem(c.id)) this.reconciliadas.add(c.id);
    }
  }

  /**
   * O login feito aqui que a nuvem ainda não guardou (a conta está com outro computador, ou a rede caiu): tenta de 5 em 5 min. Antes, o
   * registro era recusado calado, e o login novo se perdia quando a conta voltava para cá com o de antes (0.34.4).
   */
  private async registrarEsperando(): Promise<void> {
    if (!this.chave) return;
    const t = this.d.relogio.agora();
    // provedor: os dois (só a conta do Claude espera; registrarLogin usa a posse do provedor da conta)
    for (const c of Object.values(this.estado.contas)) {
      if (!c.loginEspera || t - Math.max(c.loginEspera, this.registroTentado.get(c.id) ?? 0) < 300) continue;
      this.registroTentado.set(c.id, t);
      // recusado, ou vencido e sem renovar: a próxima prova é no prazo de toda renovação que falha, e não em 5 min
      if ((await this.registrarLogin(c.id, true)) === "sem prova") this.registroTentado.set(c.id, t + RECUO_RENOVAR_S - 300);
    }
  }

  /**
   * A conta na nuvem é (e-mail, organização) desde a 0035. Antes disso, duas contas locais com o mesmo e-mail podiam
   * acabar apontando para a mesma conta da nuvem: aqui só essas duplicatas são conferidas, uma vez; o que falhar
   * tenta de novo em 5 min. Só a identidade muda; o cofre de cada uma é regravado com a cópia local.
   */
  private async reconciliarContas(): Promise<void> {
    if (!this.chave) return;
    if (!this.duplicadas) {
      const porContaId = new Map<string, string[]>();
      // provedor: os dois (o código da nuvem é de uma conta só; o registro usa a posse do provedor dela)
      for (const c of Object.values(this.estado.contas)) {
        if (!c.contaId) continue;
        const ids = porContaId.get(c.contaId) ?? [];
        ids.push(c.id);
        porContaId.set(c.contaId, ids);
      }
      this.duplicadas = new Set<string>();
      for (const ids of porContaId.values()) if (ids.length > 1) for (const id of ids) this.duplicadas.add(id);
    }
    const t = this.d.relogio.agora();
    // provedor: os dois (o código da nuvem é de uma conta só; o registro usa a posse do provedor dela)
    for (const c of Object.values(this.estado.contas)) {
      if (!this.duplicadas.has(c.id) || c.precisaLogin || this.reconciliadas.has(c.id)) continue;
      if (t - (this.reconciliacaoTentada.get(c.id) ?? 0) < 300) continue;
      this.reconciliacaoTentada.set(c.id, t);
      if (await this.registrarNaNuvem(c.id)) this.reconciliadas.add(c.id);
    }
  }

  /**
   * Conta que perdeu o login aqui (ou voltou a ter) avisa a nuvem, para o decidir() não mandá-la de novo a este ou a
   * outro computador. A nuvem só aceita para conta na mão; recusada, tenta de novo em 5 min.
   */
  private async informarLogins(): Promise<void> {
    const nuvem = this.d.nuvem;
    if (!nuvem || !this.posse) return;
    const t = this.d.relogio.agora();
    for (const c of Object.values(this.estado.contas)) {
      if (!c.contaId) continue;
      const sabido = this.loginInformado.get(c.id);
      const naMao = provedorDe(c) === "agy"
        ? (this.posseAgy?.temPosse(c.id) ?? false) || this.estado.nuvem.atribuicaoContaAgy === c.contaId
        : this.posse!.temPosse(c.id) || this.estado.nuvem.atribuicaoConta === c.contaId || c.proprio === true;
      if (sabido === c.precisaLogin || (sabido === undefined && !c.precisaLogin && !naMao)) continue;
      // "voltou a ter login" só com prova: sem ela, a conta na mão com o login morto apagava a marca posta por outro
      // computador (09/11/2026: o AIR desmarcou uma conta morta, e a nuvem a mandou ao Mac mini, que ficou sem login)
      if (!c.precisaLogin && !this.loginProvado(c, t)) continue;
      if (t - (this.loginTentado.get(c.id) ?? 0) < 300) continue;
      await this.informarLogin(c);
    }
  }

  /** O login da conta funciona aqui: de pé na principal (a em uso) ou numa leitura de uso que deu certo há pouco. */
  private loginProvado(c: ContaLocal, t: number): boolean {
    if (c.id === this.estado.ativa) {
      const u = this.trocador.ultimaPrincipal;
      if (u && u[0] === c.id && expiraEm(u[1]) > t) return true;
    }
    return !c.erro && c.lidoEm !== null && t - c.lidoEm < LOGIN_PROVADO_S;
  }

  /**
   * Conta à nuvem, já, se a conta precisa de login. Chamar com a conta na mão (posse ou atribuição): sem ela a nuvem
   * recusa, e o login morto descoberto na leitura com posse curta nunca chegava lá (09/11/2026: três contas mortas
   * seguiram sendo mandadas a outros computadores).
   */
  private async informarLogin(c: ContaLocal): Promise<boolean> {
    const nuvem = this.d.nuvem;
    if (!nuvem || !c.contaId || this.d.sombra) return false;
    const precisa = c.precisaLogin === true;
    // o recusado à espera de subir não é o login que a conta usa: por ele, a nuvem tiraria do rodízio uma conta que funciona (0.34.4)
    if (precisa && c.loginEspera) return false;
    // o login próprio (0.28.0) caído ou de volta é só deste computador: nunca marca o login comum da conta
    const r = c.proprio
      ? await (nuvem.marcarLoginProprio?.(c.contaId, precisa) ?? Promise.resolve({ ok: false })).catch(() => ({ ok: false }))
      : await nuvem.marcarLogin(c.contaId, precisa).catch(() => ({ ok: false }));
    if (r.ok) {
      this.loginInformado.set(c.id, precisa);
      this.loginTentado.delete(c.id);
    } else this.loginTentado.set(c.id, this.d.relogio.agora());
    return r.ok;
  }

  /**
   * Desligamento do serviço: a conta em uso sobe ao cofre (se outro computador assumir, pega um login válido) e as
   * contas paradas que estão na mão voltam e são soltas. A posse de uso fica e vence sozinha em 2 min.
   */
  async desligar(prazoMs = 8000): Promise<void> {
    const trabalho = (async () => {
      if (!this.posse || this.d.sombra || this.online === false) return;
      for (const [id] of [...this.posse.posses]) {
        if (id === this.estado.ativa && this.loginGuardado?.jaSubiu(id)) continue;
        // a conta de uma trilha (0.18.0) segue com as sessões da empresa: a posse fica e vence sozinha, como a da principal
        if (id === this.estado.ativa || this.trocador.trilhaDe(id)) await this.posse.devolver(id).catch(() => false);
        else await this.posse.largar(id);
      }
      // As contas do agy na mão voltam ao cofre do mesmo jeito (v3); a em uso fica com a posse, que vence sozinha.
      if (this.posseAgy) {
        for (const [id] of [...this.posseAgy.posses]) {
          if (id === this.estado.ativaAgy) await this.posseAgy.devolver(id).catch(() => false);
          else await this.posseAgy.largar(id);
        }
      }
    })();
    await Promise.race([trabalho, new Promise((r) => this.d.relogio.agendar(() => r(undefined), prazoMs))]);
    this.salvar();
    // o registro vai ao disco no ritmo dele: o que ficou só na memória é gravado aqui, e um erro não impede de sair
    try {
      this.contador.salvar();
    } catch (e) {
      this.d.log.erro(`registro de uso: ${(e as Error).message}`);
    }
    try {
      this.outros.salvar();
    } catch (e) {
      this.d.log.erro(`registro de uso (outros provedores): ${(e as Error).message}`);
    }
    this.parar();
  }

  /**
   * Alguém trocou a conta por fora do agente (ou a troca gravou o login e não conseguiu relê-lo): a que saiu volta ao cofre
   * e é solta, como numa troca daqui (0.33.0). Antes ela ficava na mão só na memória, sem ninguém renovar a posse. Se a
   * nuvem ainda a quer aqui, a busca a repõe, e ela sai da lista sozinha.
   */
  private saiuPorFora(posse: PosseCofre | null, id: string): void {
    if (this.d.sombra || !posse || !this.estado.contas[id]?.contaId) return;
    posse.marcarParaSair(id, this.d.relogio.agora() + SAIR_DEPOIS_S);
  }

  /** A conta em uso precisa estar com a posse deste computador. */
  private async garantirPosseDaAtiva(): Promise<void> {
    const ativa = this.estado.ativa;
    const c = ativa ? this.estado.contas[ativa] : null;
    if (this.semPosse !== ativa) this.semPosse = null; // saiu de uso: se voltar sem a posse, é outro aviso
    if (!ativa || !c?.contaId) return;
    if (this.posse!.temPosseDeUso(ativa)) return void (this.semPosse = null);
    // o login próprio (0.28.0) não usa posse: a posse é do login comum, que segue com outro computador
    if (c.proprio) return;
    // A nuvem só dá posse de uso da conta que ela atribuiu a este computador; se atribuiu outra, a troca vem já.
    if (this.estado.nuvem.atribuicaoConta && this.estado.nuvem.atribuicaoConta !== c.contaId) return;
    // cedida enquanto este computador estava fora do ar (0.32.0): a posse não vem, e a nuvem manda outra conta
    if (!this.estado.nuvem.atribuicaoConta && this.loginGuardado?.livre(ativa) === false) return;
    const r = await this.posse!.pegar(ativa, "uso");
    if (r.ok) {
      this.semPosse = null;
      await this.posse!.conferirCopiaDaAtiva(ativa);
    } else if (this.semPosse !== ativa) {
      this.semPosse = ativa;
      this.trocador.evento("alerta", `${c.email} está em uso aqui, mas a nuvem não deu a posse (${r.erro ?? "sem motivo"}).`, { conta: ativa });
    }
  }

  /** A conta em uso do agy precisa estar com a posse deste computador (a irmã da garantirPosseDaAtiva, v3). */
  private async garantirPosseDaAtivaAgy(): Promise<void> {
    const ativa = this.estado.ativaAgy;
    const c = ativa ? this.estado.contas[ativa] : null;
    if (!ativa || !c?.contaId || !this.posseAgy) return;
    if (this.posseAgy.temPosseDeUso(ativa)) return void (this.semPosseAgy = null);
    // A nuvem só dá posse de uso da conta que ela atribuiu a este computador; se atribuiu outra, a troca vem já.
    if (this.estado.nuvem.atribuicaoContaAgy && this.estado.nuvem.atribuicaoContaAgy !== c.contaId) return;
    const r = await this.posseAgy.pegar(ativa, "uso");
    if (r.ok) {
      this.semPosseAgy = null;
      await this.posseAgy.conferirCopiaDaAtiva(ativa);
    } else if (this.semPosseAgy !== ativa) {
      this.semPosseAgy = ativa;
      this.trocadorAgy.evento("alerta", `${c.email} (agy) está em uso aqui, mas a nuvem não deu a posse (${r.erro ?? "sem motivo"}).`, { conta: ativa });
    }
  }

  /**
   * A troca automática espera sobrar memória para a leva de processos que ela abre nos editores (memoria.ts). True
   * enquanto espera: o evento sai uma vez por espera, e o log diz quando ela acaba. A espera é da conta em uso (no
   * rodízio o destino muda a cada sorteio). Não espera em modo sombra, com sessão parada esperando conta, nem com a conta
   * em uso sem login, pausada ou sem o modelo das sessões.
   */
  private async esperarMemoriaParaTrocar(motivo: string): Promise<boolean> {
    const ativa = this.estado.ativa;
    const c = ativa ? this.estado.contas[ativa] : undefined;
    if (!this.d.memoria || this.d.sombra || !ativa || !c || !trocaPodeEsperar(motivo)) return false;
    const t = this.d.relogio.agora();
    if (c.precisaLogin || c.pausada || (this.estado.semModelo?.[ativa]?.ate ?? 0) > t) return false;
    if (this.estado.fila.some((f) => f.estado === "aguardando" && t - f.em < FILA_VALIDA_S)) return false;
    if (this.esperaMemoria?.conta !== ativa) this.esperaMemoria = null;
    const mem = await this.d.memoria().catch(() => null);
    const pctConta = pctEfetivo(c, t);
    const r = esperarMemoria(mem, { motivo, pctConta, desde: this.esperaMemoria?.desde ?? null, t });
    if (r.esperar && mem) {
      if (!this.esperaMemoria) {
        this.esperaMemoria = { conta: ativa, desde: t, esperando: true };
        const gb = ((r.levaMb ?? 0) / 1024).toFixed(1);
        this.trocador.evento(
          "aviso",
          `Segurei a troca (${motivo}): ${mem.livrePct.toFixed(0)}% de memória livre, e cada sessão aberta num editor abre um processo do assistente na troca (cerca de ${gb} GB agora). Troco quando sobrar memória, com a conta em ${TETO_ESPERA_PCT}% ou em até ${ESPERA_MAXIMA_S / 60} minutos.`,
        );
      } else this.esperaMemoria.esperando = true;
      return true;
    }
    if (this.esperaMemoria?.esperando) {
      this.esperaMemoria.esperando = false;
      const min = Math.round((t - this.esperaMemoria.desde) / 60);
      const porque = mem ? `${mem.livrePct.toFixed(0)}% de memória livre` : "sem leitura da memória";
      this.d.log.info(`[troca] fim da espera por memória depois de ${min} min (${porque}, conta em ${pctConta?.toFixed(0) ?? "?"}%)`);
    }
    return false;
  }

  /**
   * A conta em uso continua com este computador enquanto a troca espera memória. A nuvem só renova a posse da conta
   * atribuída (a nova), então a da conta em uso vencia em 2 min: outro computador podia pegá-la, o login dela não subia
   * ao cofre e a limpeza depois da troca travava (revisão da 0.10.6). Posse de renovação a cada busca; false se a nuvem
   * recusar (aí a troca não espera mais).
   */
  private async manterAtivaDuranteEspera(): Promise<boolean> {
    if (!this.estado.ativa || !this.d.nuvem || !this.posse) return true;
    return this.posse.segurar(this.estado.ativa, 0);
  }

  /**
   * A conta que a nuvem mandou não entrou: a em uso segue com este computador, porque as sessões daqui usam o login dela
   * (0.31.0). Não vale para a que pede login nem com o assistente sem conta: ninguém a usa aqui, e quem entrar nela de
   * novo em outro computador precisa dela livre.
   */
  private async segurarAtiva(a: Atribuicao): Promise<void> {
    const c = this.estado.ativa ? this.estado.contas[this.estado.ativa] : undefined;
    if (this.d.sombra || !this.posse || !a.conta_id || !c?.contaId || c.contaId === a.conta_id) return;
    if (c.precisaLogin || this.principalSemLoginHaMuito()) return;
    await this.posse.segurar(c.id);
  }

  /**
   * Aplica a conta que a nuvem atribuiu. `principalSemConta` (o conserto da credencial): o assistente está sem login,
   * então a conta entra mesmo sendo a que já consta em uso, com a cópia mais nova do cofre, e sem a espera de 1 min.
   */
  async aplicarAtribuicao(a: Atribuicao, principalSemConta = false): Promise<{ ok: boolean; erro?: string }> {
    let ok = false;
    try {
      const r = await this.aplicarAtribuicaoDentro(a, principalSemConta);
      ok = r.ok;
      return r;
    } finally {
      // vale também para a troca que para num erro (o chaveiro recusou gravar, a rede caiu)
      if (!ok) await this.segurarAtiva(a);
    }
  }

  private async aplicarAtribuicaoDentro(a: Atribuicao, principalSemConta: boolean): Promise<{ ok: boolean; erro?: string }> {
    if (!a.conta_id) return { ok: false, erro: "a nuvem não atribuiu conta" };
    this.estado.nuvem.atribuicaoConta = a.conta_id;
    const destino = this.posse!.porContaId(a.conta_id);
    const ativa = this.estado.ativa;
    // O assistente saiu da conta em uso há mais de 2 minutos (apagou um login que não renovava mais, ou alguém saiu
    // dele): a busca a repõe sozinha, renovada, no máximo a cada 10 minutos. Antes só o Corrigir repunha, e o AIR ficou
    // pedindo login (09/11/2026).
    const agora = this.d.relogio.agora();
    const repor = !principalSemConta && !!destino && destino === ativa && this.principalSemLoginHaMuito() && (this.reposta.get(a.conta_id) ?? 0) <= agora;
    if (repor) this.reposta.set(a.conta_id, agora + REPOR_CONTA_S);
    const semLogin = principalSemConta || repor;
    if (destino && destino === ativa && !semLogin) {
      this.estado.nuvem.atribuicaoVersao = Math.max(this.estado.nuvem.atribuicaoVersao, a.versao);
      this.estado.nuvem.atribuicaoConta = a.conta_id;
      this.trocaQueNaoSai = null;
      this.semResposta.delete("a atribuída");
      this.esperaMemoria = null;
      return { ok: true };
    }
    if (this.d.sombra) {
      const chave = `${a.conta_id}#${a.versao}`;
      if (this.sombraAtribuicao !== chave) {
        this.sombraAtribuicao = chave;
        const email = destino ? this.estado.contas[destino]!.email : a.conta_id;
        this.d.log.faria(`pegar a posse e trocar para ${email} (${a.motivo || "atribuição da nuvem"})`);
      }
      return { ok: false, erro: "modo sombra: o agente não troca" };
    }
    // Uma sessão de empresa ou projeto roda neste login e só pode ficar nas contas dela: o computador ficou fora, a trava
    // venceu e a nuvem mandou outra. A conta fica até a sessão fechar; depois a atribuição nova entra sozinha.
    if (!semLogin && this.trilhas?.segurandoPrincipal() && !this.trilhas.serveAsPresas(a.conta_id)) {
      if (await this.manterAtivaDuranteEspera()) return { ok: false, erro: "uma sessão de projeto está rodando na conta em uso" };
      this.d.log.info("[troca] a conta em uso foi para outro computador: a sessão do projeto segue para a conta atribuída");
    }
    if (!semLogin && (await this.esperarMemoriaParaTrocar(a.motivo || ""))) {
      if (await this.manterAtivaDuranteEspera()) return { ok: false, erro: "a troca espera sobrar memória neste computador" };
      this.d.log.info("[troca] a nuvem não deixou a conta em uso com este computador durante a espera por memória; troco agora");
    }
    const chave = `${a.conta_id}#${a.versao}`;
    if (!principalSemConta && (this.falhaAtribuicao.get(chave) ?? 0) > this.d.relogio.agora()) return { ok: false, erro: "tento de novo em 1 minuto" };
    if (destino && this.estado.contas[destino]?.proprio) return this.aplicarProprio(a, destino, chave, principalSemConta, repor);
    const nuvem = this.d.nuvem!;
    const pedidaEm = this.d.relogio.agora();
    const r = await nuvem.pegarPosse(a.conta_id, "uso", POSSE_S);
    if (!r.ok) {
      // A nuvem tem um login próprio desta conta neste computador que o estado daqui não conhece (cópia do estado
      // restaurada, agente reinstalado): sem ele, a conta não serve aqui. A nuvem o dá por caído e escolhe outra; quem
      // resolve é o Entrar neste computador. A cópia local da conta, se houver, não se sabe de qual login é: fica como o
      // próprio caído, que não pede posse, não vai ao cofre comum e não se renova (renovar uma cópia do login comum
      // derrubaria o computador que o usa).
      if (r.erro === "este computador usa o login próprio desta conta" && !this.d.sombra) {
        const local = this.posse?.porContaId(a.conta_id);
        const c = local ? this.estado.contas[local] : undefined;
        if (c && !c.proprio) {
          Object.assign(c, { proprio: true, versaoProprio: null, precisaLogin: true });
          this.salvar();
        }
        await this.d.nuvem!.marcarLoginProprio?.(a.conta_id, true).catch(() => undefined);
      }
      this.d.log.info(`a conta atribuída (${a.email ?? a.conta_id}) não veio: ${r.erro ?? "sem motivo"}; espero a nuvem`);
      return this.falhouAtribuir(a, principalSemConta, `a nuvem não entregou a conta atribuída (${r.erro ?? "sem motivo"})`);
    }
    // Sem conferir a cópia daqui, ela não entra em uso nem sobe ao cofre: a conta sai da mão, e a troca tenta de novo em 1
    // minuto. A reposição do login das sessões também, sem esperar os 10 minutos dela (0.33.2).
    const contaId = a.conta_id;
    const naoConferiu = (erro: string) => {
      const deNovo = this.d.relogio.agora() + 60;
      this.falhaAtribuicao.set(chave, deNovo);
      if (repor) this.reposta.set(contaId, deNovo);
      const linha = `a conta atribuída (${a.email ?? a.conta_id}) não entrou: ${erro}; tento de novo em 1 min`;
      this.dizerMuda("a atribuída", contaId, () => this.d.log.info(linha));
      return this.falhouAtribuir(a, principalSemConta, erro);
    };
    let id = destino;
    if (!id) {
      try {
        id = await this.posse!.materializar(a.conta_id, a.email, r.cofre, async (pasta) => void (await this.d.cli.renovar(pasta, 0)));
      } catch (x) {
        return naoConferiu((x as Error).message);
      }
      if (!id) {
        await nuvem.soltarPosse(a.conta_id).catch(() => undefined);
        return this.falhouAtribuir(a, principalSemConta, this.chave
          ? "o login da conta atribuída não abriu do cofre: entre de novo nela pelo painel (Contas, Entrar de novo)"
          : "este computador não tem a chave do cofre: ligue-o pelo painel (Computadores, Ligar computador novo) ou com reveza ligar");
      }
    } else {
      const erro = await this.posse!.sincronizar(id, r.cofre, semLogin).then(() => null, (x: Error) => x.message);
      if (erro) {
        await this.posse!.soltarSemSubir(id);
        return naoConferiu(erro);
      }
    }
    this.semResposta.delete("a atribuída");
    const ja = this.posse!.motivoNaMao(id);
    this.posse!.naMao(id, "uso", pedidaEm);
    const res = await this.trocador.trocar(id, repor ? "o assistente estava sem login" : a.motivo || "decisão da nuvem").catch(async (x) => {
      // Parou num erro (o chaveiro recusou gravar): a posse pega agora não fica só na memória, onde ninguém a renova e este
      // computador seguiria mexendo num login que já pode ser de outro (0.31.0). A que chegou a entrar segue com ele.
      this.falhaAtribuicao.set(chave, this.d.relogio.agora() + 60);
      if (ja !== "uso" && this.estado.ativa !== id) await this.posse!.largar(id!);
      throw x;
    });
    if (!res.ok) {
      // Não trocou (conta sem login guardado, rede fora na hora de identificar a principal...): solta a conta e
      // tenta de novo em 1 min, sem martelar a cada busca.
      this.falhaAtribuicao.set(chave, this.d.relogio.agora() + 60);
      // Login morto: a nuvem fica sabendo já, com a conta ainda na mão, e manda outra a este computador na busca
      // seguinte (sem isso, mandava a mesma de novo).
      if (res.erro === ERRO_LOGIN_MORTO) await this.informarLogin(this.estado.contas[id]!);
      if (ja !== "uso") await this.posse!.largar(id);
      return this.falhouAtribuir(a, principalSemConta, res.erro);
    }
    this.falhaAtribuicao.delete(chave);
    this.trocaQueNaoSai = null;
    this.esperaMemoria = null;
    this.estado.nuvem.atribuicaoVersao = a.versao;
    this.estado.nuvem.atribuicaoConta = a.conta_id;
    if (res.de && res.de !== id && this.estado.contas[res.de]?.contaId) {
      this.posse!.marcarParaSair(res.de, this.d.relogio.agora() + SAIR_DEPOIS_S);
    }
    this.retomarHeadless();
    this.salvar();
    return { ok: true };
  }

  /**
   * A nuvem atribuiu uma conta que este computador usa pelo login próprio (0.28.0, escolha à mão no painel): a troca
   * usa o login da pasta dela, sem posse e sem o cofre comum (que é o login de outro computador, e nunca entra aqui).
   * Login próprio caído: a nuvem fica sabendo já e tira a conta deste computador; quem resolve é o Entrar neste
   * computador.
   */
  private async aplicarProprio(a: Atribuicao, id: string, chave: string, principalSemConta: boolean, repor: boolean): Promise<{ ok: boolean; erro?: string }> {
    const c = this.estado.contas[id]!;
    const caiu = "o login próprio desta conta neste computador caiu: entre nela de novo neste computador pelo painel";
    if (c.precisaLogin) {
      await this.informarLogin(c);
      return this.falhouAtribuir(a, principalSemConta, caiu);
    }
    const res = await this.trocador.trocar(id, repor ? "o assistente estava sem login" : a.motivo || "escolha à mão (login próprio)");
    if (!res.ok) {
      this.falhaAtribuicao.set(chave, this.d.relogio.agora() + 60);
      if (res.erro === ERRO_LOGIN_MORTO || this.estado.contas[id]?.precisaLogin) {
        await this.informarLogin(this.estado.contas[id]!);
        return this.falhouAtribuir(a, principalSemConta, caiu);
      }
      return this.falhouAtribuir(a, principalSemConta, res.erro);
    }
    this.falhaAtribuicao.delete(chave);
    this.trocaQueNaoSai = null;
    this.esperaMemoria = null;
    this.estado.nuvem.atribuicaoVersao = a.versao;
    this.estado.nuvem.atribuicaoConta = a.conta_id;
    if (res.de && res.de !== id && this.estado.contas[res.de]?.contaId) {
      // a que saiu (do login comum) volta ao cofre comum pelo caminho de sempre
      this.posse!.marcarParaSair(res.de, this.d.relogio.agora() + SAIR_DEPOIS_S);
    }
    this.retomarHeadless();
    this.salvar();
    return { ok: true };
  }

  /**
   * Mais uma tentativa de pôr a conta atribuída que não deu certo. Com TROCA_FALHOU_TENTATIVAS tentativas em
   * TROCA_FALHOU_APOS_S, vira o erro com o motivo troca_falhou que a nuvem transforma em alerta. Um por sequência:
   * volta a avisar depois que uma troca firmar ou a nuvem mandar outra conta. O conserto da credencial não conta (o
   * painel já mostra o erro a quem pediu), nem o login vencido da própria conta em uso (0.31.0): não há troca nenhuma, ele
   * tem o próprio aviso, e o alerta de troca ainda pararia a atualização dos outros computadores.
   */
  private falhouAtribuir(a: Atribuicao, principalSemConta: boolean, erro: string | undefined): { ok: false; erro?: string } {
    if (principalSemConta || !a.conta_id || erro === ERRO_LOGIN_VENCIDO) return { ok: false, erro };
    const agora = this.d.relogio.agora();
    if (this.trocaQueNaoSai?.conta !== a.conta_id) this.trocaQueNaoSai = { conta: a.conta_id, desde: agora, vezes: 0, avisado: false };
    const s = this.trocaQueNaoSai;
    s.vezes++;
    if (s.avisado || s.vezes < TROCA_FALHOU_TENTATIVAS || agora - s.desde < TROCA_FALHOU_APOS_S) return { ok: false, erro };
    s.avisado = true;
    const destino = this.posse?.porContaId(a.conta_id);
    const email = a.email ?? (destino ? this.estado.contas[destino]?.email : null) ?? a.conta_id;
    const ativa = this.estado.ativa;
    this.trocador.evento("erro",
      `A troca para ${email} não firmou em ${Math.round((agora - s.desde) / 60)} min (${s.vezes} tentativas): ${erro ?? "sem motivo"}.`,
      { motivo: "troca_falhou", de: ativa ? this.estado.contas[ativa]?.contaId ?? null : null, para: a.conta_id });
    return { ok: false, erro };
  }

  /**
   * A atribuição do agy vinda da nuvem (v3): a irmã menor da aplicarAtribuicao. A nuvem decidiu, o Trocador do
   * agy obedece — pega a posse de uso, materializa a conta do cofre se ela ainda não mora aqui, e troca. Sem
   * trilhas, sem espera de memória e sem retomada de sessão: sessão aberta do agy não troca de conta, só as
   * novas nascem na conta nova (docs/AGY.md). Falhou, fica a conta atual e a próxima busca tenta de novo.
   */
  async aplicarAtribuicaoAgy(a: Atribuicao): Promise<void> {
    try {
      await this.aplicarAtribuicaoAgyDentro(a);
    } finally {
      // a que a nuvem mandou não entrou: a em uso segue com a posse deste computador (como na do Claude)
      const c = this.estado.ativaAgy ? this.estado.contas[this.estado.ativaAgy] : undefined;
      const outra = !this.d.sombra && !!a.conta_id && !!c?.contaId && c.contaId !== a.conta_id;
      if (outra && !c.precisaLogin && this.temAgy()) await this.posseAgy?.segurar(c.id);
    }
  }

  private async aplicarAtribuicaoAgyDentro(a: Atribuicao): Promise<void> {
    // 0.25.0: sem o agy aqui, a conta do agy não serve a este computador (a nuvem nova nem a manda; a de antes manda)
    if (!a.conta_id || !this.posseAgy || !this.temAgy()) return;
    this.estado.nuvem.atribuicaoContaAgy = a.conta_id;
    const tr = this.trocadorAgy;
    const destino = this.posseAgy.porContaId(a.conta_id);
    // a que chegou do cofre até a 0.33.5 ficou sem nome: sem ele, o login à mão nela pareceria o de uma conta nova (0.33.6)
    if (destino && a.email) this.estado.contas[destino]!.email ||= a.email.toLowerCase();
    if (destino && destino === tr.ativaAtual) return void this.semResposta.delete("a do agy");
    if (this.d.sombra) {
      const email = destino ? this.estado.contas[destino]!.email : a.conta_id;
      this.d.log.faria(`pegar a posse e trocar o agy para ${email} (${a.motivo || "atribuição da nuvem"})`);
      return;
    }
    // a troca que não firmou espera 1 minuto, como a do Claude: a cada busca, ela pegava e soltava a posse sem parar
    const chave = `agy#${a.conta_id}`;
    const falhou = () => this.falhaAtribuicao.set(chave, this.d.relogio.agora() + 60);
    if ((this.falhaAtribuicao.get(chave) ?? 0) > this.d.relogio.agora()) return;
    const nuvem = this.d.nuvem!;
    const pedidaEm = this.d.relogio.agora();
    const r = await nuvem.pegarPosse(a.conta_id, "uso", POSSE_S);
    if (!r.ok) {
      this.d.log.info(`a conta do agy atribuída (${a.email ?? a.conta_id}) não veio: ${r.erro ?? "sem motivo"}; espero a nuvem`);
      return;
    }
    const naoConferiu = (erro: string) => {
      falhou();
      const linha = `a troca do agy para ${a.email ?? a.conta_id} não firmou: ${erro}; tento de novo em 1 minuto`;
      this.dizerMuda("a do agy", chave, () => this.d.log.erro(linha));
    };
    let id = destino;
    if (!id) {
      const cli = pecasAgy(this.d.exec ?? executorReal, this.d.c).cli;
      try {
        id = await this.posseAgy.materializar(a.conta_id, a.email, r.cofre, async (pasta) => void (await cli.renovar(pasta, 0)));
      } catch (x) {
        return naoConferiu((x as Error).message);
      }
      if (!id) {
        await nuvem.soltarPosse(a.conta_id).catch(() => undefined);
        this.d.log.erro("o login da conta do agy atribuída não abriu do cofre: entre de novo nela neste computador");
        return;
      }
    } else {
      const erro = await this.posseAgy.sincronizar(id, r.cofre).then(() => null, (x: Error) => x.message);
      if (erro) {
        await this.posseAgy.soltarSemSubir(id);
        return naoConferiu(erro);
      }
    }
    this.semResposta.delete("a do agy");
    const ja = this.posseAgy.motivoNaMao(id);
    this.posseAgy.naMao(id, "uso", pedidaEm);
    const res = await tr.trocar(id, a.motivo || "decisão da nuvem").catch(async (x) => {
      // parou num erro: a posse pega agora não fica só na memória (como na do Claude)
      falhou();
      if (ja !== "uso" && this.estado.ativaAgy !== id) await this.posseAgy!.largar(id!);
      throw x;
    });
    if (!res.ok) {
      falhou();
      if (ja !== "uso") await this.posseAgy.largar(id);
      // com um login aberto pelo painel, a troca só espera ele terminar
      this.d.log[this.loginsAgy.emAndamento() ? "info" : "erro"](`a troca do agy para ${a.email ?? a.conta_id} não firmou: ${res.erro ?? "sem motivo"}; tento de novo em 1 minuto`);
      return;
    }
    this.falhaAtribuicao.delete(chave);
    if (res.de && res.de !== id && this.estado.contas[res.de]?.contaId) {
      this.posseAgy.marcarParaSair(res.de, this.d.relogio.agora() + SAIR_DEPOIS_S);
    }
    this.salvar();
  }

  // ------------------------------------------------------------------------------------------------ atualização

  private arquivoAtualizacao(): string {
    return path.join(this.d.c.base, "atualizacao.json");
  }

  /** O texto que vai à nuvem não leva o caminho da pasta pessoal, que costuma ter o nome da pessoa. */
  private semPastaPessoal(texto: string): string {
    const home = this.d.c.home;
    return home && home.length > 1 ? texto.split(home).join("~") : texto;
  }

  /**
   * Erro escrito no log do agente (disco cheio, cofre recusando, arquivo que não se grava) vai ao painel como evento,
   * para quem acompanha de longe ver na hora. O mesmo erro sobe uma vez a cada 30 min, e no máximo 10 por hora.
   * O que já é evento (linha "[erro] ...", escrita pelo trocador) já subiu pelo aoEvento.
   */
  erroDoLog(texto: string): void {
    if (!this.d.nuvem || this.d.sombra || texto.startsWith("[")) return;
    const t = this.d.relogio.agora();
    const limpo = this.semPastaPessoal(texto).slice(0, 280);
    const chave = limpo.replace(/[0-9a-f]{6,}|\d+/gi, "#");
    const ultimo = this.errosDoLog.get(chave);
    if (ultimo !== undefined && t - ultimo < ERRO_DO_LOG_REPETIDO_S) return;
    this.errosDoLogNaHora = this.errosDoLogNaHora.filter((e) => t - e < 3600);
    if (this.errosDoLogNaHora.length >= ERROS_DO_LOG_POR_HORA) return;
    this.errosDoLog.set(chave, t);
    if (this.errosDoLog.size > 200) this.errosDoLog.delete(this.errosDoLog.keys().next().value!);
    this.errosDoLogNaHora.push(t);
    void this.d.nuvem.evento("erro", `Erro no agente: ${limpo}`, { log: true }).catch(() => undefined);
  }

  /** Evento local e na nuvem (o "info" não sobe sozinho pelo aoEvento: aqui sobe de propósito). */
  private registrarEvento(tipo: "info" | "erro", texto: string, dados: Record<string, unknown>): void {
    this.trocador.evento(tipo, texto, dados);
    if (tipo === "info" && this.d.nuvem && !this.d.sombra) void this.d.nuvem.evento("info", this.semPastaPessoal(texto), dados).catch(() => undefined);
  }

  /** A versão mais nova publicada, lida do GitHub oficial no máximo a cada 6 h (guardada para sobreviver ao reinício). */
  async conferirVersaoNova(): Promise<void> {
    if (!this.d.versoes) return;
    const arq = path.join(this.d.c.base, "versoes.json");
    if (!this.versaoNovaLidaEm) {
      const c = lerJson<{ lidoEm?: number; maisNova?: string | null }>(arq);
      if (c && typeof c.lidoEm === "number") {
        this.versaoNovaLidaEm = c.lidoEm;
        this.versaoNova = typeof c.maisNova === "string" ? c.maisNova : null;
      }
    }
    const t = this.d.relogio.agora();
    if (t - this.versaoNovaLidaEm < CONFERIR_VERSAO_S) return;
    this.versaoNovaLidaEm = t; // antes de pedir: falha não vira um pedido por busca
    try {
      this.versaoNova = (await this.d.versoes.publicadas())[0] ?? null;
      gravarJson(arq, { lidoEm: t, maisNova: this.versaoNova });
    } catch (e) {
      this.d.log.erro(`versões publicadas: ${(e as Error).message}`);
    }
  }

  /** A atualização em andamento, se houver (o arquivo é do próprio agente). */
  atualizacaoPendente(): Pendente | null {
    const p = lerJson<Pendente>(this.arquivoAtualizacao());
    return p && typeof p.para === "string" && typeof p.em === "number" ? p : null;
  }

  /**
   * Atualizar sozinho (opção da instalação `atualizar_sozinho`, desligada de fábrica): com versão nova publicada, de
   * madrugada (entre 3h e 5h no fuso da instalação) ou assim que o agente a acha (na conferência de 6 em 6 horas ou no
   * Verificar atualização do painel). Sempre num momento calmo e com a vez da nuvem (um computador por vez: o próximo só
   * quando o anterior voltou na versão nova; se um voltou para a anterior, ninguém mais), pelo mesmo caminho do botão do
   * painel, com a trava de compatibilidade.
   */
  async talvezAtualizarSozinho(): Promise<void> {
    const cfg = this.configNuvem;
    const nuvem = this.d.nuvem;
    const modo = modoAtualizar(cfg.atualizar_sozinho);
    if (modo === "desligada") this.esperaCalma = null;
    if (modo === "desligada" || !nuvem || this.d.sombra || !this.d.versoes || this.publicando) return;
    const para = this.versaoNova;
    if (!para || compararVersao(para, VERSAO) <= 0) return;
    const t = this.d.relogio.agora();
    if (modo === "madrugada" && !naMadrugada(t, cfg.fuso)) return;
    if (this.atualizacaoPendente()) return;
    if (!this.momentoCalmo()) return this.avisarSemCalma(para, t);
    this.esperaCalma = null;
    // a vez é pedida no máximo a cada 5 minutos; a que nem começou (o pacote não baixou) espera: de madrugada, a noite
    // seguinte; assim que sair, uma hora
    const esperaNaoComecou = modo === "madrugada" ? 12 * 3600 : 3600;
    if (t - this.vezPedidaEm < 300 || t - this.sozinhoNaoComecouEm < esperaNaoComecou) return;
    // versão já recusada pela trava: só pede a vez quando a nuvem tiver as migrações dela (sem baixar o pacote de novo)
    if (this.travaNuvem?.para === para && !(await this.travaLiberou())) return;
    this.vezPedidaEm = t;
    const vez = await nuvem.vezDeAtualizar(VERSAO, para).catch(() => ({ pode: false, motivo: "sem rede" }));
    if (!vez.pode) {
      if (this.motivoSemVez !== vez.motivo) this.d.log.info(`atualizar sozinho para a ${para}: ainda não (${vez.motivo ?? "sem motivo"})`);
      this.motivoSemVez = vez.motivo;
      return;
    }
    const r = await this.atualizarPrograma(para, { comando: null, sozinho: true, modo });
    if (!r.ok) {
      // a trava espera a nuvem (conferida de 5 em 5 minutos); o resto, o tempo de cima
      if (!r.precisaNuvem) this.sozinhoNaoComecouEm = t;
      await nuvem.resultadoAtualizacao(para, "nao_comecou", r.erro).catch(() => undefined);
    }
  }

  /** Nenhuma troca de conta em andamento nem sessão do assistente no limite agora. */
  momentoCalmo(): boolean {
    return this.motivoSemCalma() === null;
  }

  /** Por que agora não é um momento calmo (null = é). Antes, o portão só dizia "não", e ninguém via o motivo (27/11/2026). */
  motivoSemCalma(): string | null {
    const t = this.d.relogio.agora();
    // os motivos que duram vêm primeiro: a trava geral que o ciclo segura por instantes não troca o motivo de um episódio
    const saidas = (this.posse?.saidasSegurandoCalma(t) ?? 0) + (this.posseAgy?.saidasSegurandoCalma(t) ?? 0);
    if (saidas) return `${saidas === 1 ? "1 conta saindo de uso ainda não devolvida" : `${saidas} contas saindo de uso ainda não devolvidas`} ao cofre`;
    // a troca esperando memória: nada de atualização, publicação ou `claude update` agora
    if (this.esperaMemoria?.esperando) return "troca de conta esperando memória livre";
    if (this.estado.fila.some((f) => f.estado === "aguardando" && t - f.em < FILA_VALIDA_S)) return "sessão esperando conta na fila";
    const ativa = this.estado.ativa ? this.estado.contas[this.estado.ativa] : null;
    if (ativa && !((pctEfetivo(ativa, t) ?? 0) < 100)) return "conta em uso no limite";
    if (t - (this.estado.trocadaEm || 0) < 300) return "troca de conta há menos de 5 min";
    if (this.trocador.geral.ocupada) return "agente ocupado com as contas (troca ou conferência)";
    return null;
  }

  /**
   * Acompanha o episódio sem calma, a cada busca: uma linha no registro quando passa de 10 min (e a cada troca de motivo
   * depois disso), outra na volta. O diagnóstico leva o motivo e desde quando (`infoCalma`).
   */
  private acompanharCalma(): void {
    const t = this.d.relogio.agora();
    const motivo = this.motivoSemCalma();
    const ep = this.semCalma;
    if (!motivo) {
      if (ep?.avisado) this.d.log.info(`momento calmo de volta depois de ${Math.floor((t - ep.desde) / 60)} min`);
      this.semCalma = null;
      return;
    }
    if (!ep) {
      this.semCalma = { motivo, desde: t, avisado: false };
      return;
    }
    if (ep.motivo !== motivo) {
      ep.motivo = motivo;
      if (ep.avisado) this.d.log.info(`sem momento calmo, agora por: ${motivo}`);
    }
    if (!ep.avisado && t - ep.desde >= CALMA_AVISO_S) {
      ep.avisado = true;
      this.d.log.info(`sem momento calmo há ${Math.floor((t - ep.desde) / 60)} min (${motivo}): atualização, publicação e conferência do assistente esperam`);
    }
  }

  /** O episódio sem calma, para o diagnóstico que o painel recebe (null = calmo). */
  infoCalma(): { motivo: string; desde: string } | null {
    const ep = this.semCalma;
    return ep ? { motivo: ep.motivo, desde: new Date(ep.desde * 1000).toISOString() } : null;
  }

  /**
   * A atualização sozinha para `para` bateu no portão da calma. Soma o tempo entre passagens seguidas pelo portão (uma
   * lacuna maior que `CALMA_LACUNA_S`, como o dia fora da janela da madrugada ou o agente parado, não conta) e, passadas
   * 6 h somadas, manda um evento na nuvem com o motivo, uma vez por espera. A espera zera quando o portão fica calmo ou a
   * atualização sozinha é desligada. A chave é `calma`, e não `atualizacao`, para não entrar no andamento de uma
   * atualização que o painel acompanha.
   */
  private avisarSemCalma(para: string, t: number): void {
    if (this.esperaCalma?.para !== para) this.esperaCalma = { para, somado: 0, vistoEm: t, avisado: false };
    const e = this.esperaCalma;
    e.somado += Math.min(Math.max(t - e.vistoEm, 0), CALMA_LACUNA_S);
    e.vistoEm = t;
    if (e.avisado || e.somado < CALMA_EVENTO_S) return;
    e.avisado = true;
    const motivo = this.motivoSemCalma() ?? this.semCalma?.motivo ?? "sem motivo";
    this.registrarEvento("info", `A atualização sozinha para a ${para} espera um momento calmo há ${Math.floor(e.somado / 3600)} h: ${motivo}.`, {
      calma: "sem_calma",
      para,
      motivo,
    });
  }

  /**
   * Atualiza o programa deste computador para `pedida` (X.Y.Z ou "mais_nova"): só versão publicada do repositório
   * oficial e maior que esta, pelo instalador da própria versão nova, num processo separado (atualizar.ts).
   */
  async atualizarPrograma(pedida: string, origem: { comando: number | null; sozinho: boolean; modo?: ModoAtualizar }): Promise<ResultadoAtualizar> {
    if (this.d.sombra) return { ok: false, status: 409, erro: "modo sombra: o agente não se atualiza" };
    if (!this.d.versoes || !this.d.exec) return { ok: false, status: 501, erro: "este agente não se atualiza pelo painel" };
    const pendente = this.atualizacaoPendente();
    if (pendente) return { ok: false, status: 409, erro: `já há uma atualização em andamento (para a ${pendente.para})` };
    // a publicação roda num processo deste agente: atualizar agora a derrubaria no meio
    if (this.publicando) return { ok: false, status: 409, erro: `publicando as funções e o painel da ${this.publicando}: tente de novo daqui a pouco` };
    let publicadas: string[];
    try {
      publicadas = await this.d.versoes.publicadas();
    } catch (e) {
      return { ok: false, status: 502, erro: `não consegui ler as versões publicadas (${(e as Error).message})` };
    }
    this.versaoNova = publicadas[0] ?? this.versaoNova;
    const escolha = escolherVersao(pedida, VERSAO, publicadas);
    if (!escolha.ok) return { ok: false, status: 409, erro: escolha.erro };
    const para = escolha.versao;
    const sozinho = origem.sozinho ? { modo: origem.modo ?? "madrugada" } : {};
    const dados = { atualizacao: "falhou", de: VERSAO, para, comando: origem.comando, sozinho: origem.sozinho, ...sozinho };
    // a mesma versão já foi recusada pela trava: confere a nuvem antes de baixar o pacote de novo
    const recusada = this.travaNuvem?.para === para ? this.travaNuvem : null;
    if (recusada && !(await this.travaLiberou(true))) return this.recusaDaTrava(recusada);
    let pasta: string | null = null;
    let instalador: string;
    let precisa: string[];
    let resumos: Record<string, string[]>;
    try {
      pasta = fs.mkdtempSync(path.join(os.tmpdir(), "reveza-atualizar-"));
      const pacote = path.join(pasta, `reveza-${para}.tar.gz`);
      await this.d.versoes.baixar(para, pacote);
      extrairTarGz(pacote, path.join(pasta, "pacote"));
      instalador = acharInstalador(path.join(pasta, "pacote"), para);
      precisa = migracoesDoPacote(path.dirname(path.dirname(instalador)));
      resumos = resumosDoPacote(path.dirname(path.dirname(instalador)));
    } catch (e) {
      if (pasta) fs.rmSync(pasta, { recursive: true, force: true });
      const motivo = (e as Error).message;
      this.registrarEvento("erro", `A atualização para a ${para} não começou: ${motivo}.`, { ...dados, motivo });
      return { ok: false, status: 502, erro: `a atualização não começou: ${motivo}` };
    }
    // a trava de compatibilidade: a nuvem já tem as migrações que a versão nova traz? (a nuvem vem antes)
    if (this.d.nuvem) {
      const c = await this.conferirMigracoes(para, precisa, resumos);
      if (!c.ok) {
        fs.rmSync(pasta, { recursive: true, force: true });
        if (!c.precisaNuvem) {
          this.registrarEvento("erro", `A atualização para a ${para} não começou: ${c.erro}.`, { ...dados, motivo: c.erro });
          return { ok: false, status: 503, erro: `a atualização não começou: ${c.erro}` };
        }
        const trava: TravaNuvem = { para, precisa, resumos, faltam: c.faltam, conferidaEm: this.d.relogio.agora() };
        this.travaNuvem = trava;
        if (this.travaAvisada !== para) {
          this.travaAvisada = para;
          this.registrarEvento("info", `A versão ${para} precisa da nuvem atualizada primeiro: use Atualizar a nuvem, no painel (Computadores).`, {
            ...dados,
            atualizacao: "precisa_nuvem",
            faltam: c.faltam?.slice(0, 20) ?? null,
          });
        }
        return this.recusaDaTrava(trava);
      }
    }
    if (this.travaNuvem?.para === para) this.travaNuvem = null;
    fs.mkdirSync(this.d.c.logs, { recursive: true, mode: 0o700 });
    const log = path.join(this.d.c.logs, `atualizacao-${para}.log`);
    const resultado = path.join(pasta, "resultado.json");
    const instalacao = lerJson<{ semServico?: boolean }>(path.join(this.d.c.base, "instalacao.json"));
    const registro = { de: VERSAO, para, comando: origem.comando, em: this.d.relogio.agora(), pasta, log, resultado, sozinho: origem.sozinho, ...sozinho };
    gravarJson(this.arquivoAtualizacao(), registro);
    try {
      await rodarSeparado({
        sistema: this.d.sistema,
        exec: this.d.exec,
        node: this.d.node ?? process.execPath,
        env: this.d.ambienteDoInstalador ?? {},
        pasta,
        instalador,
        log,
        resultado,
        // sem token nenhum: só este computador (a nuvem se atualiza sozinha; funções e painel, pela atualização completa)
        args: ["--atualizar", "--sim", ...(instalacao?.semServico ? ["--sem-servico"] : [])],
      });
    } catch (e) {
      fs.rmSync(this.arquivoAtualizacao(), { force: true });
      fs.rmSync(pasta, { recursive: true, force: true });
      const motivo = (e as Error).message;
      this.registrarEvento("erro", `A atualização para a ${para} não começou: ${motivo}.`, { ...dados, motivo });
      return { ok: false, status: 500, erro: `a atualização não começou: ${motivo}` };
    }
    const como = !origem.sozinho ? "pedido pelo painel" : origem.modo === "assim_que_sair" ? "sozinho, assim que saiu" : "sozinho, de madrugada";
    this.registrarEvento("info", `Atualizando de ${VERSAO} para ${para} (${como}). Log: ${log}`, { ...dados, atualizacao: "pedida" });
    return { ok: true, de: VERSAO, para };
  }

  private recusaDaTrava(t: TravaNuvem): ResultadoAtualizar {
    return { ok: false, status: 409, erro: textoPrecisaNuvem(t.para), precisaNuvem: { para: t.para, faltam: t.faltam } };
  }

  /**
   * A trava de compatibilidade: a nuvem tem todas as migrações que vieram no pacote, com o mesmo conteúdo? Pergunta os
   * nomes e os resumos (agente_migracoes). Nuvem que já está nesta versão ou adiante (nuvem_versao) só precisa ter os
   * nomes: uma reaplicável dela pode ser mais nova que a do pacote. Nuvem de antes da 0.2.1 (sem a função) ou sem o
   * registro conta como desatualizada; sem rede ou outro erro, não se sabe agora, e também não atualiza.
   */
  async conferirMigracoes(
    para: string,
    precisa: string[],
    resumos: Record<string, string[]>,
  ): Promise<{ ok: true } | { ok: false; precisaNuvem: true; faltam: string[] | null } | { ok: false; precisaNuvem: false; erro: string }> {
    const nuvem = this.d.nuvem;
    if (!nuvem) return { ok: true };
    let aplicadas: MigracoesDaNuvem | null;
    try {
      aplicadas = await nuvem.migracoesAplicadas();
    } catch (e) {
      const semFuncao = e instanceof ErroNuvem && (e.codigo === "PGRST202" || e.codigo === "42883");
      if (semFuncao) return { ok: false, precisaNuvem: true, faltam: null };
      return { ok: false, precisaNuvem: false, erro: `não consegui conferir as migrações da nuvem (${(e as Error).message})` };
    }
    if (aplicadas === null) return { ok: false, precisaNuvem: true, faltam: null };
    const versaoDaNuvem = this.configNuvem.nuvem_versao;
    const aFrente = typeof versaoDaNuvem === "string" && VERSAO_VALIDA.test(versaoDaNuvem) && compararVersao(versaoDaNuvem, para) >= 0;
    const faltam = faltamNaNuvem(precisa, aplicadas, aFrente ? null : resumos);
    return faltam.length ? { ok: false, precisaNuvem: true, faltam } : { ok: true };
  }

  /** A versão recusada pela trava pode seguir? Confere a nuvem de novo (no máximo a cada 5 minutos, menos se forçar). */
  private async travaLiberou(forcar = false): Promise<boolean> {
    const tr = this.travaNuvem;
    if (!tr) return true;
    const t = this.d.relogio.agora();
    if (!forcar && t - tr.conferidaEm < TRAVA_CONFERIR_S) return false;
    tr.conferidaEm = t;
    const c = await this.conferirMigracoes(tr.para, tr.precisa, tr.resumos);
    if (c.ok) {
      this.travaNuvem = null;
      this.d.log.info(`a nuvem já tem as migrações da ${tr.para}: a atualização pode seguir`);
      return true;
    }
    if (c.precisaNuvem) tr.faltam = c.faltam;
    return false;
  }

  /**
   * O "Verificar atualização" do painel: lê agora a versão mais nova publicada (sem esperar as 6 horas; no máximo uma
   * vez por minuto) e conta o que achou. Com a atualização sozinha ligada, o resto segue o jeito escolhido: assim que
   * sair, a próxima busca já pede a vez; de madrugada, espera a janela.
   */
  async conferirAgora(): Promise<{ ok: true; corpo: Record<string, unknown> } | { ok: false; status: number; erro: string }> {
    if (!this.d.versoes) return { ok: false, status: 501, erro: "este agente não confere versões pelo painel" };
    const t = this.d.relogio.agora();
    if (t - this.versaoNovaLidaEm >= CONFERIR_AGORA_S) {
      this.versaoNovaLidaEm = t;
      try {
        this.versaoNova = (await this.d.versoes.publicadas())[0] ?? null;
        gravarJson(path.join(this.d.c.base, "versoes.json"), { lidoEm: t, maisNova: this.versaoNova });
      } catch (e) {
        return { ok: false, status: 502, erro: `não consegui ler as versões publicadas (${(e as Error).message})` };
      }
    }
    if (this.travaNuvem && this.travaNuvem.para === this.versaoNova) await this.travaLiberou(true);
    // o próximo agente_ola leva o diagnóstico com a versão nova (o cartão do computador mostra)
    this.diagnosticoEm = 0;
    const nova = !!this.versaoNova && compararVersao(this.versaoNova, VERSAO) > 0;
    const pendente = this.atualizacaoPendente();
    return {
      ok: true,
      corpo: {
        ok: true,
        conferido: true,
        atual: VERSAO,
        mais_nova: this.versaoNova,
        nova,
        atualizando: pendente && !pendente.relatado ? pendente.para : null,
        // a mais nova precisa da nuvem e do painel atualizados primeiro (a trava já recusou esta versão aqui)
        precisa_nuvem: !!this.travaNuvem && this.travaNuvem.para === this.versaoNova,
      },
    };
  }

  /**
   * Quem estiver rodando depois de uma atualização conta como ela terminou: o agente novo (subiu na versão pedida) ou o
   * antigo (o instalador falhou, ou voltou para a anterior). A pasta temporária só sai quando o instalador terminou.
   */
  async vigiarAtualizacao(): Promise<void> {
    const p = this.atualizacaoPendente();
    if (!p) return;
    const t = this.d.relogio.agora();
    const r = lerJson<{ codigo?: number; erro?: string }>(p.resultado);
    const terminou = !!r || t - p.em > ATUALIZACAO_VALIDA_S;
    let atual: Pendente = p;
    if (!p.relatado) {
      let fim: "concluida" | "falhou" | null = null;
      let motivo = "";
      if (VERSAO === p.para) fim = "concluida";
      else if (r) {
        fim = "falhou";
        motivo = r.erro ?? ultimaLinha(p.log) ?? `o instalador saiu com o código ${r.codigo}`;
      } else if (terminou) {
        fim = "falhou";
        motivo = "a atualização não terminou em 30 minutos";
      }
      if (!fim) return;
      const dados = { atualizacao: fim, de: p.de, para: p.para, comando: p.comando ?? null, sozinho: !!p.sozinho, ...(p.sozinho ? { modo: p.modo ?? "madrugada" } : {}) };
      if (fim === "concluida") this.registrarEvento("info", `Atualizado de ${p.de} para ${p.para}.`, dados);
      else {
        this.registrarEvento("erro", `A atualização de ${p.de} para ${p.para} não deu certo: ${motivo}. Este computador segue na ${VERSAO}.`, {
          ...dados,
          motivo: motivo.slice(0, 200),
        });
      }
      atual = { ...p, relatado: true, fim, motivo: motivo.slice(0, 200) };
      gravarJson(this.arquivoAtualizacao(), atual);
    }
    // a atualização sozinha conta à nuvem como terminou: libera a vez, ou para os outros e vira alerta
    if (atual.sozinho && !atual.nuvemAvisada && atual.fim && this.d.nuvem) {
      const ok = await this.d.nuvem.resultadoAtualizacao(atual.para, atual.fim, atual.motivo || null).then(() => true, () => false);
      if (!ok) return; // sem rede: conta na busca seguinte
      atual = { ...atual, nuvemAvisada: true };
      gravarJson(this.arquivoAtualizacao(), atual);
    }
    if (!terminou) return;
    fs.rmSync(this.arquivoAtualizacao(), { force: true });
    // só a pasta temporária que o próprio agente criou
    if (path.basename(p.pasta).startsWith("reveza-atualizar-") && path.dirname(path.resolve(p.pasta)) === path.resolve(os.tmpdir())) {
      fs.rmSync(p.pasta, { recursive: true, force: true });
    }
    if (this.d.sistema === "windows" && this.d.exec) await this.d.exec.rodar(["schtasks", "/Delete", "/F", "/TN", TAREFA_ATUALIZAR]).catch(() => undefined);
  }

  // ------------------------------------------------------------------------------------------------ atualização completa

  /**
   * Atualização completa (desligada de fábrica): com os tokens cifrados na nuvem, a nuvem já na versão nova e as funções
   * ou o painel dela ainda fora do ar, o primeiro computador ligado e calmo que pegar a vez publica (um por vez, a vez
   * é do banco). Qualquer sistema serve: é o instalador da versão nova, com o Node deste agente.
   */
  async talvezPublicar(): Promise<void> {
    const nuvem = this.d.nuvem;
    if (!nuvem || this.d.sombra || !this.d.versoes || !this.d.exec || !this.chave || this.publicando) return;
    await this.contarPublicacao();
    const cfg = this.configNuvem;
    if (!completaLigada(cfg) || !this.d.refNuvem) return;
    const p = pendenteDaPublicacao(cfg);
    if (!p.versao || (!p.funcoes && !p.painel) || compararVersao(p.versao, PUBLICA_DESDE) < 0) return;
    const vez = cfg.publicacao_vez as { para?: unknown; estado?: unknown } | undefined;
    if (vez && vez.para === p.versao && vez.estado === "falhou") return; // parou: quem pede de novo é o administrador
    if (this.atualizacaoPendente() || !this.momentoCalmo()) return;
    const t = this.d.relogio.agora();
    if (t - this.publicacaoPedidaEm < 300) return;
    this.publicacaoPedidaEm = t;
    const r = await nuvem.vezDePublicar(p.versao).catch(() => ({ pode: false, motivo: "sem rede", funcoes: false, painel: false }));
    if (!r.pode) {
      if (this.motivoSemPublicar !== r.motivo) this.d.log.info(`publicar funções e painel da ${p.versao}: ainda não (${r.motivo ?? "sem motivo"})`);
      this.motivoSemPublicar = r.motivo;
      return;
    }
    this.motivoSemPublicar = null;
    const para = p.versao;
    this.publicando = para;
    this.fundo(
      this.publicar(para, { funcoes: r.funcoes, painel: r.painel }).finally(() => {
        this.publicando = null;
      }),
    );
  }

  /**
   * Publica as funções e/ou o painel da versão `para` pelo instalador DELA (`--publicar-nuvem`): só versão publicada do
   * repositório oficial, pacote da tag pelo endereço fixo, os tokens abertos com a chave do cofre na memória e entregues
   * pela entrada padrão. O que o instalador escreve vai para o log sem nenhum pedaço dos tokens.
   */
  async publicar(para: string, partes: { funcoes: boolean; painel: boolean }): Promise<{ ok: boolean; motivo: string | null }> {
    const nuvem = this.d.nuvem!;
    let segredos: string[] = [];
    let motivo: string | null = null;
    let pasta: string | null = null;
    let ocupada = false;
    try {
      const tokens = abrirTokens(this.chave!, await nuvem.credenciaisLer());
      segredos = [tokens.supabase, tokens.vercel];
      const publicadas = await this.d.versoes!.publicadas();
      if (!publicadas.includes(para)) throw new Error(`a ${para} não é uma versão publicada do Reveza`);
      pasta = fs.mkdtempSync(path.join(os.tmpdir(), "reveza-publicar-"));
      const pacote = path.join(pasta, `reveza-${para}.tar.gz`);
      await this.d.versoes!.baixar(para, pacote);
      extrairTarGz(pacote, path.join(pasta, "pacote"));
      const instalador = acharInstalador(path.join(pasta, "pacote"), para);
      const lista = [partes.funcoes && "funcoes", partes.painel && "painel"].filter(Boolean).join(",");
      this.d.log.info(`publicando ${lista} da ${para} (atualização completa)`);
      const r = await this.d.exec!.rodar([this.d.node ?? process.execPath, instalador, "--publicar-nuvem", "--ref", this.d.refNuvem!, "--partes", lista], {
        entrada: JSON.stringify(tokens),
        env: this.d.ambienteDoInstalador ?? {},
        cwd: pasta,
        timeoutMs: PUBLICACAO_VALIDA_MS,
        arvore: true,
      });
      const saida = semSegredos(`${r.saida}${r.erro}`, segredos).replace(/\x1b\[[0-9;]*m/g, "");
      fs.mkdirSync(this.d.c.logs, { recursive: true, mode: 0o700 });
      gravarAtomico(path.join(this.d.c.logs, `publicacao-${para}.log`), saida);
      if (r.codigo === PUBLICACAO_OCUPADA) ocupada = true;
      else if (r.codigo !== 0) {
        const linhas = saida.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        motivo = (linhas.reverse().find((l) => /Parei|Stopped|erro|falh/i.test(l)) ?? linhas[0] ?? `o instalador saiu com o código ${r.codigo}`).slice(0, 200);
      }
    } catch (e) {
      motivo = semSegredos(String((e as Error).message ?? e), segredos).slice(0, 200);
    } finally {
      if (pasta) fs.rmSync(pasta, { recursive: true, force: true });
    }
    if (ocupada) {
      // a publicação de antes (de um agente que caiu com o instalador vivo) segue e grava o que publicou
      this.d.log.info(`publicar ${para}: outra publicação segue viva neste computador; espero ela terminar`);
      return { ok: false, motivo: "outra publicação em andamento neste computador" };
    }
    if (motivo) this.d.log.erro(`a publicação da ${para} não deu certo: ${motivo}`);
    else this.d.log.info(`funções e painel da ${para} publicados`);
    this.publicacaoAContar = { para, estado: motivo ? "falhou" : "concluida", motivo };
    await this.contarPublicacao();
    return { ok: !motivo, motivo };
  }

  /** Conta à nuvem como a publicação terminou (sem rede, tenta na busca seguinte). */
  private async contarPublicacao(): Promise<void> {
    const c = this.publicacaoAContar;
    if (!c || !this.d.nuvem) return;
    const ok = await this.d.nuvem.resultadoPublicacao(c.para, c.estado, c.motivo).then(() => true, () => false);
    if (ok) this.publicacaoAContar = null;
  }

  // ------------------------------------------------------------------------------------------------ conserto

  /**
   * O conserto da credencial em uso (`reveza doctor` e o Corrigir do painel): o assistente está sem login, ou com um
   * login morto. Com nuvem, entra a conta que ela atribuiu a este computador (do cofre, com a posse); sem nuvem, a conta
   * em uso se ainda serve, senão a melhor livre. Sempre pelo trocador: nada de gravar credencial por fora dele.
   */
  async consertarCredencial(): Promise<{ ok: boolean; texto: string }> {
    if (this.d.sombra) {
      return { ok: false, texto: "modo sombra: o agente não troca conta (para sair da sombra: instalador com --atualizar --sair-da-sombra)" };
    }
    const antes = await this.principalComLogin();
    if (antes) return { ok: true, texto: `o assistente já está com login (${antes})` };
    let r: { ok: boolean; erro?: string };
    if (this.d.nuvem && this.posse) {
      // traz a atribuição mais nova; dentro de uma busca (o Corrigir do painel chega numa) não roda de novo
      await this.busca();
      const a = this.ultimaAtribuicao;
      if (!a?.conta_id) {
        return {
          ok: false,
          texto:
            this.online === false
              ? "o agente está sem falar com a nuvem, que é quem escolhe a conta: confira a internet e corrija de novo"
              : "a nuvem ainda não mandou conta para este computador: escolha uma no painel (Computadores, Trocar conta agora)",
        };
      }
      r = await this.aplicarAtribuicao(a, true);
    } else {
      // a que tem o login morto fica marcada (precisa de login) e sai da escolha: tenta a próxima livre
      let destino = this.contaParaConserto();
      if (!destino) {
        return { ok: false, texto: "nenhuma conta livre neste computador agora (no limite, pausadas ou sem login): entre de novo numa delas ou espere o reset" };
      }
      r = await this.trocador.trocar(destino, "conserto: o assistente estava sem login");
      for (let i = 0; i < 3 && r.erro === ERRO_LOGIN_MORTO && (destino = this.contaParaConserto()); i++) {
        r = await this.trocador.trocar(destino, "conserto: o assistente estava sem login");
      }
    }
    const depois = await this.principalComLogin();
    if (depois) return { ok: true, texto: `o assistente voltou a ter login: ${depois}` };
    if (r.ok) return { ok: false, texto: "a conta entrou, mas o login dela não vale mais: entre de novo nela pelo painel (Contas, Entrar de novo)" };
    if (r.erro === "não consegui identificar a conta em uso") {
      return {
        ok: false,
        texto: "o login em uso venceu e as sessões ainda podem renová-lo (ou falta rede para conferir): se o assistente seguir pedindo login, corrija de novo em 15 minutos",
      };
    }
    if (r.erro === "conta sem login guardado") return { ok: false, texto: "a conta escolhida está sem login guardado: entre de novo nela pelo painel (Contas, Entrar de novo)" };
    if (r.erro === ERRO_LOGIN_MORTO) {
      const morta = this.ultimaAtribuicao?.email ?? "a conta deste computador";
      return {
        ok: false,
        texto: this.d.nuvem
          ? `o login de ${morta} venceu e não renova mais: ela ficou marcada para entrar de novo (Contas, Entrar de novo), e a nuvem manda outra conta, que entra em segundos`
          : "o login da conta escolhida venceu e não renova mais: entre de novo nela (reveza contas conectar <email>)",
      };
    }
    return { ok: false, texto: r.erro ?? "a troca não aconteceu" };
  }

  /**
   * O conserto das contas que pedem login aqui (o Corrigir do painel e o `reveza doctor`): com a posse curta, a cópia do
   * cofre entra no lugar da daqui quando é mais nova (alguém entrou de novo nela em outro computador) e a leitura de uso
   * confere se o login abre. A que está com outro computador funciona lá e fica para a leitura de depois. Só com a nuvem.
   */
  async consertarContas(): Promise<{ ok: boolean; texto: string }> {
    if (this.d.sombra) return { ok: false, texto: "modo sombra: o agente não mexe nas contas" };
    if (!this.d.nuvem || !this.posse) return { ok: false, texto: "sem a nuvem, o login só volta entrando de novo: reveza contas conectar <email>" };
    const voltaram: string[] = [];
    const emOutro: string[] = [];
    const semConferir: string[] = [];
    const seguem: string[] = [];
    for (const c of Object.values(this.estado.contas)) {
      if (!c.contaId || c.id === this.estado.ativa) continue;
      // 0.25.0: o conserto é do login do Claude; a conta do agy não tem o arquivo dele e seria marcada sem login
      if (provedorDe(c) !== "claude") continue;
      if (!c.precisaLogin && (await this.cred.ler(c.pasta).catch(() => null))) continue;
      const lida = await this.posse
        .com(c.id, "leitura", async () => {
          await this.trocador.lerUso(c.id, true);
          const agora = this.estado.contas[c.id];
          // morta de fato: a nuvem fica sabendo com a posse na mão
          if (agora?.precisaLogin && this.loginInformado.get(c.id) !== true) await this.informarLogin(agora);
          return true;
        })
        .catch((x) => (x instanceof CopiaNaoConferida ? x : null));
      const agora = this.estado.contas[c.id];
      if (!agora) continue;
      if (lida instanceof CopiaNaoConferida) semConferir.push(agora.email);
      else if (lida === null) emOutro.push(agora.email);
      else if (!agora.precisaLogin && (await this.cred.ler(agora.pasta).catch(() => null))) voltaram.push(agora.email);
      else seguem.push(agora.email);
    }
    this.salvar();
    const partes = [
      voltaram.length ? `voltaram com o login do cofre: ${voltaram.join(", ")}` : "",
      // as partes se separam por ponto e vírgula: dentro delas, só vírgula
      emOutro.length ? `com outro computador agora (o login vale lá, confiro de novo depois): ${emOutro.join(", ")}` : "",
      semConferir.length ? `o login guardado aqui não se leu agora (confiro de novo depois): ${semConferir.join(", ")}` : "",
      seguem.length ? `precisam entrar de novo pelo painel (Contas, Entrar de novo): ${seguem.join(", ")}` : "",
    ].filter(Boolean);
    return { ok: !seguem.length && !semConferir.length, texto: partes.join("; ") || "nenhuma conta pedindo login" };
  }

  /**
   * O assistente está sem login e a conta que a nuvem mandou está para chegar: a busca aplica a atribuição em segundos
   * (computador recém-ligado ou recém-atualizado, ou a nuvem mandou outra conta). Não vale para a conta que já consta
   * em uso (a busca não a põe de volta: aí é o conserto) nem depois de 2 minutos (algo travou: também é o conserto).
   * A prova final do instalador espera por isto antes de conferir, e o doctor mostra aviso em vez de falha
   * (12/10/2026: a prova acusou "nenhum login" 1 a 2 s antes de o agente novo pôr a conta).
   */
  esperandoConta(): boolean {
    if (!this.d.nuvem || !this.posse || this.d.sombra) return false;
    const tr = this.trocador;
    if (tr.principalLida && tr.principalSemLoginDesde === null) return false;
    if (this.d.relogio.agora() - (tr.principalSemLoginDesde ?? this.iniciadoEm) > ESPERA_CONTA_S) return false;
    if (this.online === null) return true; // ainda não falou com a nuvem: a atribuição vem na primeira busca
    const a = this.ultimaAtribuicao;
    if (!a?.conta_id) return false;
    const destino = this.posse.porContaId(a.conta_id);
    return !destino || destino !== this.estado.ativa;
  }

  /**
   * O assistente está sem login de conta há mais tempo que a espera da conta a caminho (a principal já foi lida), ou
   * com o login da conta em uso morto (vencido, recusado pela API e sem renovação das sessões há 15 min, 0.16.4).
   */
  private principalSemLoginHaMuito(): boolean {
    const tr = this.trocador;
    if (!tr.principalLida) return false;
    if (tr.principalMorta) return true;
    return tr.principalSemLoginDesde !== null && this.d.relogio.agora() - tr.principalSemLoginDesde > ESPERA_CONTA_S;
  }

  /** Conta em uso cuja falta de leitura já foi avisada (uma vez por episódio). */
  private leituraParadaAvisada: string | null = null;

  /**
   * A conta em uso sem leitura de uso recente (nem da API nem das sessões) por mais de 15 min: a nuvem decide a troca
   * com esse número, então o painel fica sabendo, uma vez por episódio, com o motivo (16/11/2026: um computador ficou
   * 7 horas sem ler a conta em uso, mandando o número velho, e ninguém viu).
   */
  private vigiarLeituraDaAtiva(): void {
    const ativa = this.estado.ativa;
    const c = ativa ? this.estado.contas[ativa] : undefined;
    if (!ativa || !c || this.d.sombra) return;
    const t = this.d.relogio.agora();
    const desde = Math.max(c.lidoEm ?? 0, this.estado.trocadaEm || 0, this.iniciadoEm);
    if (t - desde <= LEITURA_VALIDA_S) {
      if (this.leituraParadaAvisada === ativa) {
        this.leituraParadaAvisada = null;
        this.d.log.info(`[uso] voltei a ler o uso de ${c.email}`);
      }
      return;
    }
    if (this.leituraParadaAvisada === ativa) return;
    this.leituraParadaAvisada = ativa;
    const min = Math.round((t - desde) / 60);
    const porque = c.erro ?? (this.trocador.principalSemLoginDesde !== null ? "o assistente está sem login" : "nenhuma leitura deu certo");
    this.trocador.evento(
      "alerta",
      `Não leio o uso de ${c.email}, a conta em uso, há ${min} min (${porque}). Sem esse número, a troca automática deste computador não sabe quando trocar.`,
      { conta: ativa },
    );
  }

  /** O e-mail da conta com login de pé na principal (dentro da validade, ou com renovação), ou null. */
  private async principalComLogin(): Promise<string | null> {
    const blob = await this.cred.ler(PRINCIPAL).catch(() => null);
    const h = hashToken(blob);
    if (!h || (expiraEm(blob) <= this.d.relogio.agora() && !temRenovacao(blob))) return null;
    const ultima = this.trocador.ultimaPrincipal;
    if (ultima && hashToken(ultima[1]) === h) return this.estado.contas[ultima[0]]?.email ?? null;
    if (expiraEm(blob) <= this.d.relogio.agora()) return null; // vencido e de ninguém conhecido: a API não diz de quem é
    const perfil = await this.trocador.identidade(blob).catch(() => null);
    return perfil?.email ?? null;
  }

  /** Sem nuvem: a conta em uso se ainda serve; senão a melhor livre; senão a menos usada das que têm login. */
  private contaParaConserto(): string | null {
    const t = this.d.relogio.agora();
    // 0.25.0: o login que entra é o do Claude; a conta do agy não serve (o Trocador do Claude a marcaria sem login)
    const e = vistaDoProvedor(this.estado, "claude");
    const serve = (id: string) => {
      const c = e.contas[id];
      return !!c && !c.precisaLogin && !c.pausada && (pctEfetivo(c, t) ?? 0) < gatilhoDeTroca(e);
    };
    if (e.ativa && serve(e.ativa)) return e.ativa;
    const livre = candidata(e, t);
    if (livre) return livre;
    return (
      // provedor: e é a vista do Claude (acima): o login que entra é o dele
      Object.keys(e.contas)
        .filter(serve)
        .sort((a, b) => (pctEfetivo(e.contas[a]!, t) ?? 0) - (pctEfetivo(e.contas[b]!, t) ?? 0))[0] ?? null
    );
  }

  // ------------------------------------------------------------------------------------------------ comandos

  async comando(id: number): Promise<void> {
    if (this.comandosVistos.has(id)) return;
    this.comandosVistos.add(id);
    if (this.comandosVistos.size > 500) this.comandosVistos = new Set([...this.comandosVistos].slice(-200));
    if (this.d.sombra) {
      this.d.log.faria(`reservar e responder o comando ${id}`);
      return;
    }
    const nuvem = this.d.nuvem!;
    const r = await nuvem.reservarComando(id);
    if (!r.ok || !r.comando) return;
    const cmd = r.comando;
    const tratar = async (): Promise<void> => {
      let resposta: Resposta;
      try {
        resposta = await this.executar(cmd);
      } catch (e) {
        this.d.log.erro(`comando ${cmd.acao}: ${(e as Error).message}`);
        resposta = { status: 500, corpo: { ok: false, erro: "falha interna no computador; veja o log do agente" } };
      }
      await nuvem.responderComando(id, resposta.status, resposta.corpo as Record<string, unknown>).catch(() => undefined);
      this.d.log.info(`comando ${cmd.acao} (${id}) -> ${resposta.status}`);
    };
    await tratar();
  }

  // ------------------------------------------------------------------------------------------------ computador novo

  /** A janela de liberar computador novo, que roda à parte (espera a pessoa digitar); os testes esperam por ela. */
  emEspera: Promise<void> | null = null;

  /**
   * Pedidos de computador novo abertos na instalação. Mais de um ao mesmo tempo: recusa todos (e anula a janela aberta).
   * Um só, com a janela marcada para este computador: toca o som e abre a janela pedindo o código que aparece no
   * computador novo. Sem tela, o pedido fica aberto para `reveza ligar XXXX-XXXX-YYYY`.
   */
  private async vigiarLigacoes(pedidos: PedidoLigacao[]): Promise<void> {
    if (this.d.sombra || !this.chave || this.chaveDaInstalacao === false) return;
    const nuvem = this.d.nuvem!;
    if (pedidos.length > 1) {
      if (this.janelaLigacao) this.janelaLigacao.anulada = true;
      for (const p of pedidos) await nuvem.ligacaoRecusar(p.computador_id, "dois_pedidos").catch(() => undefined);
      this.avisarLigacaoDupla();
      return;
    }
    const p = pedidos[0];
    const chave = p ? `${p.computador_id}|${p.pedido_em}|${p.aprovador_em}` : "";
    if (this.janelaLigacao) {
      // a janela aberta é de um pedido que não está mais aberto (ou mudou): o que se digitar nela não libera nada
      if (this.janelaLigacao.chave !== chave) this.janelaLigacao.anulada = true;
      return;
    }
    if (!p || !p.para_mim || this.janelasAbertas.has(chave)) return;
    this.janelasAbertas.add(chave);
    if (this.janelasAbertas.size > 50) this.janelasAbertas = new Set([...this.janelasAbertas].slice(-20));
    if (!this.d.exec) return this.avisarSemTela(p);
    const janela = { chave, anulada: false };
    this.janelaLigacao = janela;
    this.emEspera = this.confirmarLigacao(p, janela)
      .catch((e) => this.d.log.erro(`ligação de computador novo: ${(e as Error).message}`))
      .finally(() => {
        if (this.janelaLigacao === janela) this.janelaLigacao = null;
        this.emEspera = null;
      });
  }

  private avisarSemTela(p: PedidoLigacao): void {
    if (this.semTelaAvisado.has(p.computador_id)) return;
    this.semTelaAvisado.add(p.computador_id);
    this.d.log.info("um computador novo pediu para entrar, e este computador não tem tela para a janela: rode reveza ligar com o código que aparece nele");
  }

  private async confirmarLigacao(p: PedidoLigacao, janela: { anulada: boolean }): Promise<void> {
    const nuvem = this.d.nuvem!;
    // o código não se calcula inteiro aqui: a primeira parte confere com a chave pública do pedido, e a parte sorteada
    // (os 4 últimos, que só existem na tela do computador novo) vai na cifra do envelope
    let segredo: string | null = null;
    const confere = async (digitado: string) => (segredo = await conferirCodigo(digitado, p.publica)) !== null;
    // a língua é a do painel que escolheu este computador (só "pt-BR" ou "en"; o texto da janela é fixo)
    const idioma = p.idioma === "en" ? "en" : "pt-BR";
    void this.somDaTroca(true);
    for (let tentativa = 1; tentativa <= TENTATIVAS_CODIGO; tentativa++) {
      const r = await pedirConfirmacao(this.d.exec!, this.d.sistema, confere, idioma, process.env, tentativa > 1);
      // outro pedido chegou enquanto a janela estava aberta: nem o código certo libera este
      if (janela.anulada) {
        this.d.log.info(`ligação de computador novo: ${LIGACAO_DUPLA}`);
        return;
      }
      if (r === "sem_tela") return this.avisarSemTela(p);
      if (r === "sem_resposta") {
        this.d.log.info("ligação de computador novo: ninguém respondeu à janela; o pedido segue aberto para reveza ligar com o código");
        return;
      }
      if (r === "recusou") {
        await nuvem.ligacaoRecusar(p.computador_id, "recusado_na_tela").catch(() => undefined);
        this.trocador.evento("info", "Pedido de computador novo recusado na tela deste computador.");
        return;
      }
      if (r === "liberou") {
        // de novo, logo antes de entregar: um pedido que chegou durante a janela anula este
        if (janela.anulada || !this.chave || !segredo) return;
        await entregarChave(nuvem, this.chave, p, segredo);
        this.trocador.evento("info", "Computador novo liberado aqui: a chave do cofre foi entregue cifrada só para ele.");
        return;
      }
    }
    await nuvem.ligacaoRecusar(p.computador_id, "codigo_errado").catch(() => undefined);
    // "info" fica só aqui (a nuvem registra a recusa com os dados dela, para o painel)
    this.trocador.evento("info", "Pedido de computador novo recusado: o código digitado não conferiu três vezes.");
  }

  private ligacaoDuplaAvisadaEm = 0;
  private avisarLigacaoDupla(): void {
    // um aviso (com som) por rodada de pedidos, não um por pedido
    if (this.d.relogio.agora() - this.ligacaoDuplaAvisadaEm < 60) return;
    this.ligacaoDuplaAvisadaEm = this.d.relogio.agora();
    this.trocador.evento("info", `Pedido de computador novo: ${LIGACAO_DUPLA}.`);
    void this.somDaTroca(true);
  }

  permitidas(): Set<string> | null {
    try {
      const linhas = fs.readFileSync(this.d.c.permitidas, "utf8").split(/\r?\n/);
      return new Set(linhas.map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith("#")));
    } catch {
      return null;
    }
  }

  async executar(cmd: ComandoNuvem): Promise<Resposta> {
    const recusa = (status: number, erro: string): Resposta => ({ status, corpo: { ok: false, erro } });
    if (!ACOES.has(cmd.acao)) return recusa(403, "ação não permitida");
    if (JSON.stringify(cmd.corpo).length > 4096) return recusa(413, "pedido grande demais");
    // Quem expira comando velho é a nuvem (2 min); se ela mandar a hora, confere aqui também.
    const criado = cmd.criado_em ? isoParaEpoch(cmd.criado_em) : null;
    if (criado && this.d.relogio.agora() - criado > COMANDO_VALIDO_S) return recusa(410, "pedido expirado");
    const corpo = cmd.corpo;
    switch (cmd.acao) {
      case "conectar":
      case "entrar_de_novo": {
        let email = typeof corpo.email === "string" ? corpo.email.trim().toLowerCase() : "";
        if (cmd.acao === "entrar_de_novo" && typeof corpo.conta_id === "string") {
          const id = this.posse?.porContaId(corpo.conta_id);
          if (id) email = this.estado.contas[id]!.email;
        }
        if (!EMAIL_VALIDO.test(email)) return recusa(400, "e-mail inválido");
        const lista = this.permitidas();
        if (lista && !lista.has(email)) return recusa(403, "este computador só conecta as contas da lista dele (contas-permitidas.txt)");
        // uma conta de mesmo e-mail que já foi removida sai antes: depois, este login pareceria ser dela
        this.fundo(this.esquecerRemovidas(true));
        const l = this.logins.iniciar(email, null, cmd.acao === "entrar_de_novo" && UUID_VALIDO.test(String(corpo.conta_id)) ? String(corpo.conta_id) : null);
        await this.logins.aguardarEndereco(l);
        return { status: 200, corpo: { ok: true, login_id: l.id, url: l.url, janela: l.janela, estado: l.estado, mensagem: l.mensagem, chave_codigo: l.codigo.chave } };
      }
      case "entrar_proprio": {
        // 0.28.0: o login desta conta só para este computador (a mesma conta em dois computadores, cada um com o seu
        // Entrar). Nunca vai ao cofre comum nem toma o login comum de quem já usa a conta.
        const contaId = typeof corpo.conta_id === "string" ? corpo.conta_id.trim().toLowerCase() : "";
        const email = typeof corpo.email === "string" ? corpo.email.trim().toLowerCase() : "";
        if (!UUID_VALIDO.test(contaId)) return recusa(400, "conta inválida");
        if (!EMAIL_VALIDO.test(email)) return recusa(400, "e-mail inválido");
        const lista = this.permitidas();
        if (lista && !lista.has(email)) return recusa(403, "este computador só conecta as contas da lista dele (contas-permitidas.txt)");
        if (!this.d.nuvem?.gravarLoginProprio || !this.chave) return recusa(409, "este computador não guarda login próprio (sem nuvem ou sem a chave do cofre)");
        const local = this.posse?.porContaId(contaId);
        const bloqueio = local ? this.bloqueioProprio(local) : null;
        if (bloqueio) return recusa(409, bloqueio.motivo);
        const organizacaoId = typeof corpo.organizacao_id === "string" && corpo.organizacao_id ? corpo.organizacao_id : null;
        const l = this.logins.iniciar(email, { contaId, organizacaoId, bloqueio: (id) => this.bloqueioProprio(id) });
        await this.logins.aguardarEndereco(l);
        return { status: 200, corpo: { ok: true, login_id: l.id, url: l.url, janela: l.janela, estado: l.estado, mensagem: l.mensagem, chave_codigo: l.codigo.chave } };
      }
      case "codigo_login": {
        // espera a resposta do login (até 4 s): o painel mostra a recusa do Claude Code em vez de só "enviado"
        const r = await this.logins.enviarCodigo(String(corpo.login_id ?? ""), String(corpo.codigo ?? ""));
        return { status: r.ok ? 200 : 400, corpo: r };
      }
      case "cancelar_login": {
        const r = this.logins.cancelar(String(corpo.login_id ?? ""));
        return { status: r.ok ? 200 : 400, corpo: r };
      }
      case "conectar_agy":
      case "entrar_de_novo_agy": {
        // o espelho do conectar do Claude, para o outro provedor (logins-agy.ts): as ações são outras porque
        // o programa, o arquivo de token e o endereço do login são outros — um agente sem a v4 nem as aceita
        let email = typeof corpo.email === "string" ? corpo.email.trim().toLowerCase() : "";
        if (cmd.acao === "entrar_de_novo_agy" && typeof corpo.conta_id === "string") {
          const id = this.posseAgy?.porContaId(corpo.conta_id);
          // a que chegou do cofre até a 0.33.5 está aqui sem nome: vale o e-mail do pedido, e o login lhe dá o nome (0.33.8)
          if (id) email = this.estado.contas[id]!.email || email;
          const dele = email && this.estado.contas[this.trocadorAgy.contaPorEmail(email) ?? ""]?.contaId;
          if (id && dele && dele !== corpo.conta_id) {
            return recusa(409, t(`${email} já é o e-mail de outra conta do agy neste computador`, `${email} is already the email of another agy account on this computer`));
          }
        }
        if (!EMAIL_VALIDO.test(email)) return recusa(400, "e-mail inválido");
        const lista = this.permitidas();
        if (lista && !lista.has(email)) return recusa(403, "este computador só conecta as contas da lista dele (contas-permitidas.txt)");
        const obstaculo = await this.loginsAgy.obstaculo();
        if (obstaculo) return recusa(409, obstaculo);
        this.fundo(this.esquecerRemovidas(true)); // como no do Claude, acima
        const l = await this.loginsAgy.iniciar(email, UUID_VALIDO.test(String(corpo.conta_id)) ? String(corpo.conta_id) : null).catch((e: Error) => {
          if (e instanceof LoginRecusado) return e.message;
          throw e;
        });
        if (typeof l === "string") return recusa(409, l);
        await this.loginsAgy.aguardarEndereco(l);
        return { status: 200, corpo: { ok: true, login_id: l.id, url: l.url, janela: null, estado: l.estado, mensagem: l.mensagem, chave_codigo: l.codigo.chave } };
      }
      case "codigo_login_agy": {
        const r = this.loginsAgy.codigo(String(corpo.login_id ?? ""), String(corpo.codigo ?? ""));
        return { status: r.ok ? 200 : 400, corpo: r };
      }
      case "cancelar_login_agy": {
        const r = this.loginsAgy.cancelar(String(corpo.login_id ?? ""));
        return { status: r.ok ? 200 : 400, corpo: r };
      }
      case "atualizar": {
        // com a versão no corpo, é atualizar o PROGRAMA (só X.Y.Z ou "mais_nova"); sem nada, é reler as contas
        if (Object.keys(corpo).length) {
          const p = lerPedido(corpo);
          if (!p.ok) return recusa(400, p.erro);
          if ("assistente" in p) {
            if (this.d.sombra) return recusa(409, "em modo sombra o agente não mexe no assistente de código");
            if (this.assistenteAtualizando) return recusa(409, "o assistente de código já está atualizando neste computador");
            const de = await this.d.cli.versao().catch(() => null);
            // o `claude update` pode levar minutos (baixa o programa): responde já, e o painel vê o fim no diagnóstico
            this.fundo(this.atualizarAssistente(false, p.alvo));
            return { status: 200, corpo: { ok: true, assistente: true, atualizando: true, de, ...(p.alvo ? { alvo: p.alvo } : {}) } };
          }
          if ("conferir" in p) {
            const c = await this.conferirAgora();
            return c.ok ? { status: 200, corpo: c.corpo } : recusa(c.status, c.erro);
          }
          const r = await this.atualizarPrograma(p.versao, { comando: cmd.id ?? null, sozinho: false });
          if (!r.ok) {
            if (!r.precisaNuvem) return recusa(r.status, r.erro);
            return { status: r.status, corpo: { ok: false, erro: r.erro, precisa_nuvem: true, para: r.precisaNuvem.para, faltam: r.precisaNuvem.faltam?.slice(0, 20) ?? null } };
          }
          return { status: 200, corpo: { ok: true, atualizando: true, de: r.de, para: r.para } };
        }
        await this.atualizarTudo();
        return { status: 200, corpo: { ok: true } };
      }
      case "diagnostico": {
        // o pedido à mão procura segredo nos registros agora; o periódico (agente_ola) leva o resultado da última busca
        await this.registrosAgora();
        // Corrigir pelo painel: só o sim/não vem da nuvem; o que roda é a lista fechada de conserto.ts
        if (corpo.corrigir === true) {
          if (!this.d.consertar) return recusa(501, "este agente não conserta pelo painel");
          const r = await this.d.consertar();
          const texto = `Conserto pedido pelo painel: ${r.resumo}.`.slice(0, 300);
          this.trocador.evento("info", texto);
          // o evento "info" não sobe sozinho (aoEvento): o conserto vai à nuvem de propósito, para ficar registrado
          await this.d.nuvem
            ?.evento("info", texto, { conserto: true, comando: cmd.id ?? null, corrigidos: r.corrigidos ?? 0, nao_deu: r.naoDeu ?? 0 })
            .catch(() => undefined);
          // o próximo agente_ola leva o diagnóstico de depois do conserto para o guardado na nuvem
          this.diagnosticoParaMandar = r.diagnostico;
          return { status: 200, corpo: { ok: true, corrigir: true, diagnostico: r.diagnostico } };
        }
        const diag = this.d.diagnostico ? await this.d.diagnostico() : {};
        // o Rodar agora: o guardado na nuvem também fica novo (antes só mudava na conferência de 10 em 10 min)
        if (this.d.diagnostico) this.diagnosticoParaMandar = diag;
        return { status: 200, corpo: { ok: true, diagnostico: diag } };
      }
      case "ligar":
        // a frase cifrada para o navegador saiu na 0.2.0: o computador novo mostra o código e a pessoa digita aqui
        return recusa(410, LIGAR_PELO_PAINEL_SAIU);
      case "retomar_sessao": {
        const sessao = String(corpo.sessao ?? "");
        const f = this.estado.fila.find((x) => x.sessao === sessao);
        if (!f) return recusa(404, "sessão desconhecida neste computador");
        if (f.estado !== "aguardando") return recusa(409, `a sessão já foi ${f.estado}`);
        // sessão com tela continua sozinha pelo mod; retomar no terminal por cima dela daria duas conversas ao mesmo tempo
        if (f.tipo !== "headless") return recusa(409, "sessão com tela: ela continua sozinha quando a conta troca");
        const r = this.retomar(f.sessao, false, undefined, f.rotina, f.trilha);
        if (!r) return recusa(404, "a conversa ou a pasta em que ela rodava não está mais neste computador");
        if ("semConta" in r) {
          if (r.empresa && f.trilha !== r.empresa) {
            f.trilha = r.empresa;
            this.trilhas?.manterPedida(r.empresa);
            this.salvar();
          }
          return recusa(409, "a conta deste projeto não está livre agora; a sessão volta sozinha quando ela soltar");
        }
        if ("vivo" in r) {
          return recusa(
            409,
            `a sessão ainda roda neste computador (processo ${r.vivo}): retomar agora abriria outra cópia dela; ela volta sozinha quando esse processo sair, se tiver parado no limite`,
          );
        }
        if ("programa" in r) {
          f.estado = "descartada";
          this.salvar();
          return recusa(409, `a sessão é do ${r.programa}, que a reabre sozinho na conta nova; retomar daqui abriria outra cópia dela`);
        }
        f.estado = "retomada";
        this.trocador.evento("retomada", `Retomei a sessão ${f.sessao.slice(0, 8)} pelo painel.`, { sessao: f.sessao });
        this.salvar();
        return { status: 200, corpo: { ok: true } };
      }
    }
    return recusa(403, "ação não permitida");
  }

  async atualizarTudo(): Promise<void> {
    await this.trocador.conferirPrincipal();
    // provedor: os dois (lerUsoConta manda cada conta ao Trocador do provedor dela)
    for (const id of Object.keys(this.estado.contas)) await this.lerUsoConta(id, true);
    if (!this.comNuvem) await this.agir();
    else await this.relatarUso(true);
    this.salvar();
  }

  // ------------------------------------------------------------------------------------------------ contas novas

  /**
   * O token que um login do agy produziu, pelo caminho do `reveza agy importar` (importar-agy.ts): o blob vai
   * sozinho para uma pasta temporária e a importação de sempre o cadastra — dedup pelo hash, e-mail do
   * `id_token_email` do arquivo, conta em contas-agy. A pasta temporária some no fim; o token fica só na conta.
   */
  private async importarTokenAgy(blob: Blob, pedido: LoginAgy): Promise<{ id: string; email: string | null } | null> {
    const dir = fs.mkdtempSync(path.join(this.d.c.base, "login-agy-imp-"));
    try {
      fs.writeFileSync(path.join(dir, ARQUIVO_TOKEN_AGY), JSON.stringify(blob), { mode: 0o600 });
      const { cred } = pecasAgy(this.d.exec ?? executorReal, this.d.c);
      const rel = await importarContasAgy({ de: dir, pedido, estado: this.estado, trocador: this.trocadorAgy, cred, salvar: () => this.salvar() });
      const c = rel.contas[0];
      if (!c) return null;
      // a parada do agy nunca lida não teria quem tirasse a marca de quem pede login (0.33.6)
      Object.assign(this.estado.contas[c.id]!, { precisaLogin: false, erro: null });
      return { id: c.id, email: c.email };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /** O término de um login do agy (v4): o espelho do loginTerminou, sem leitura de uso — a conta nova está
   * estacionada (a ativa foi restaurada) e a leitura dela é a do ciclo do agy, nas bordas, como a de qualquer
   * conta importada. O registro na nuvem é o de sempre (registrarNaNuvem roteia pela posse do provedor). */
  private async loginAgyTerminou(login: LoginAgy, id: string | null): Promise<void> {
    if (this.d.nuvem && !this.d.sombra) {
      void this.d.nuvem
        .evento("conexao", login.mensagem, { login_id: login.id, estado: login.estado, email: login.email, provedor: "agy" })
        .catch(() => undefined);
    }
    if (!id) return;
    this.salvar();
    await this.registrarLogin(id, !!login.esperou);
    this.salvar();
  }

  private async loginTerminou(login: Login, id: string | null): Promise<void> {
    if (this.d.nuvem && !this.d.sombra) {
      void this.d.nuvem
        .evento("conexao", login.mensagem, { login_id: login.id, estado: login.estado, email: login.email })
        .catch(() => undefined);
    }
    if (!id) return;
    this.salvar();
    await this.loginGuardado?.entrou(id).catch((e) => this.d.log.erro(`login guardado: ${(e as Error).message}`));
    if ((await this.registrarLogin(id, !!login.esperou)) === "espera" && this.d.nuvem) {
      // o mesmo login, contado de novo: quem entrou pelo painel fica sabendo que ele não se perdeu
      const texto = `O login novo de ${login.email} está guardado neste computador e passa a valer sozinho quando a conta for solta pelo outro.`;
      this.d.log.info(texto);
      void this.d.nuvem
        .evento("conexao", texto, { login_id: login.id, estado: login.estado, email: login.email, espera: true })
        .catch(() => undefined);
    }
    await this.lerUsoConta(id, true);
    this.salvar();
  }

  /**
   * O login guardado da conta abre a conta agora? O que passou horas à espera pode ter sido cancelado, e entraria no cofre por cima de
   * um vivo. Chamar com a posse: o acesso vencido se renova. Sem resposta, não se sabe, e ele segue esperando.
   */
  private async loginVale(id: string): Promise<boolean> {
    await this.trocador.lerUso(id, true);
    const c = this.estado.contas[id];
    return !!c && !c.precisaLogin && expiraEm(await lerPasta(this.cred, this.trocador.entradaDe(id))) > this.d.relogio.agora();
  }

  /**
   * O login que esperou pode ser mais velho que o do cofre (0.33.3; os do agy, 0.33.5), e o registro grava sem comparar: antes,
   * a posse curta deixa na pasta e no cofre o mais novo. Sem a posse, não há registro: a conta está com outro computador,
   * ou foi removida e voltaria com outro número. O que não se guardou na nuvem fica marcado, e a busca tenta de novo (0.34.4). Só se
   * registra o que esperou, e não o do cofre que entrou no lugar dele: a nuvem tiraria da conta a marca de "precisa entrar de novo".
   */
  private async registrarLogin(id: string, esperou: boolean): Promise<"guardado" | "espera" | "sem prova" | "falhou"> {
    const c = this.estado.contas[id];
    const posse = c && provedorDe(c) === "agy" ? this.posseAgy : this.posse;
    const comparar = esperou && c?.contaId && !c.proprio && posse;
    const marca = !!comparar && provedorDe(c) === "claude";
    if (marca) c.loginEspera ??= this.d.relogio.agora(); // `sincronizar` tira a marca se o do cofre ganhar
    // a posse pega agora acabou de comparar com o cofre; a que já estava na mão, ou a conta em uso, não
    const comparou = marca && !posse.temPosse(id) && id !== this.estado.ativa && !this.trocador.trilhaDe(id);
    let semProva = false;
    let semVolta = false; // recusado antes, e o cofre não tem outro para pôr no lugar
    const provar = async () => {
      const x = this.estado.contas[id];
      if (!marca) return true;
      if (!x?.loginEspera) return false;
      semVolta = x.precisaLogin && comparou;
      semProva = x.precisaLogin || !(await this.loginVale(id));
      return !semProva;
    };
    // null: a posse não veio, porque a conta está com outro computador
    const pode =
      !comparar ||
      (await posse.com(id, "login", provar).catch((e: unknown) => {
        const erro = (e as Error).message;
        if (this.esperaAvisada.get(id) !== erro) this.d.log.erro(`login que esperou: ${erro}`);
        this.esperaAvisada.set(id, erro);
        return false;
      }));
    const guardou = !!pode && (await this.registrarNaNuvem(id));
    if (guardou) this.esperaAvisada.delete(id);
    // lida de novo: a conta pode ter saído daqui, ou passado ao login próprio, durante a espera
    const agora = this.estado.contas[id];
    if (!agora) return "falhou";
    const perdeu = marca && !agora.loginEspera;
    const acabou = perdeu || semVolta || (!marca && agora.precisaLogin);
    const espera = !guardou && !acabou && !this.d.sombra && !!this.d.nuvem && !!this.chave && !agora.proprio && provedorDe(agora) === "claude";
    if (espera) agora.loginEspera ??= this.d.relogio.agora();
    else if (agora.loginEspera) agora.loginEspera = null;
    if (guardou) return "guardado";
    if (semProva) return "sem prova";
    return espera && !agora.precisaLogin && (pode === null || (pode && !!posse?.comOutro(id))) ? "espera" : "falhou";
  }

  /**
   * Por que a conta local `id` não pode passar ao login próprio agora (null = pode). Já própria, pode (é o Entrar de
   * novo dela). Com o login comum em uso aqui (a principal, uma trilha, posse, saída ou posse curta), não: o login novo
   * tomaria o lugar do comum que a nuvem acha que está aqui, e o cofre comum ficaria com uma cópia que ninguém renova.
   */
  bloqueioProprio(id: string): Bloqueio | null {
    const c = this.estado.contas[id];
    const nao = (motivo: string, passageiro = false) => ({ motivo, passageiro });
    if (!c || c.proprio) return null;
    if (provedorDe(c) !== "claude") return nao("o login próprio é só para contas do Claude");
    if (id === this.estado.ativa) return nao("a conta está em uso aqui pelo login comum: este computador já tem o login dela");
    if (this.trocador.trilhaDe(id)) return nao("a conta está numa sessão de projeto deste computador: feche a sessão antes");
    if (this.posse?.ocupada(id)) return nao("a conta está na mão deste computador agora: tente de novo em alguns minutos", true);
    return null;
  }

  async registrarNaNuvem(id: string): Promise<boolean> {
    if (!this.posse || this.d.sombra) return false;
    if (!this.chave) {
      this.trocador.evento("alerta", "Conta conectada só neste computador: falta a chave do cofre (`reveza ligar`).", { conta: id });
      return false;
    }
    // A posse é a do provedor da conta: a do Claude para as dele, a posseAgy para as do agy (v3).
    const conta = this.estado.contas[id];
    const posse = conta && provedorDe(conta) === "agy" ? this.posseAgy : this.posse;
    if (!posse) return false;
    return posse.registrarNaNuvem(id).catch((e) => {
      this.d.log.erro(`registrar conta na nuvem: ${(e as Error).message}`);
      return false;
    });
  }

  // ------------------------------------------------------------------------------------------------ relatos

  /** Janelas e histórico das contas que este computador tem em mãos (a nuvem ignora as outras). */
  async relatarUso(forcar = false): Promise<void> {
    const nuvem = this.d.nuvem;
    if (!nuvem || !this.posse) return;
    const t = this.d.relogio.agora();
    const janelas: JanelaNuvem[] = [];
    const historico: PontoNuvem[] = [];
    // A posse é a do provedor da conta (v3): a do agy mora na posseAgy.
    // O login próprio (0.28.0) vivo também conta: o uso dele é da mesma conta, e a nuvem aceita de quem o tem.
    const temPosse = (c: ContaLocal) =>
      (c.proprio === true && !c.precisaLogin) || ((provedorDe(c) === "agy" ? this.posseAgy : this.posse)?.temPosse(c.id) ?? false);
    // provedor: os dois (temPosse olha a posse do provedor da conta)
    for (const c of Object.values(this.estado.contas)) {
      if (!c.contaId || !c.lidoEm || !temPosse(c)) continue;
      // Só leitura recente: a nuvem grava a hora da chegada como a hora da leitura, e a decisão confia nela. Antes o
      // último número conhecido ia de novo a cada minuto, e uma conta que o computador não conseguia mais ler parecia
      // lida agora (16/11/2026: a nuvem viu 57% por 7 horas numa conta que estava em 100%, e não trocou).
      const fresca = t - c.lidoEm <= LEITURA_VALIDA_S;
      for (const j of fresca ? c.janelas : []) {
        janelas.push({
          conta_id: c.contaId,
          tipo: j.tipo,
          pct: j.pct,
          reset_em: j.resetEm ? epochParaIso(j.resetEm) : null,
          fonte: c.fonte === "sessao" ? "sessao" : "api",
        });
      }
      const ultimo = this.historicoEnviado.get(c.id) ?? 0;
      for (const p of this.estado.historico[c.id] ?? []) {
        if (p.t > ultimo) historico.push({ conta_id: c.contaId, em: epochParaIso(p.t), p5: p.p5, p7: p.p7 });
      }
    }
    const assinatura = JSON.stringify(janelas);
    if (!forcar && assinatura === this.usoEnviado && !historico.length && t - this.usoEnviadoEm < 60) return;
    if (!janelas.length && !historico.length) return;
    await nuvem.relatarUso(janelas.slice(0, 100), historico.slice(-500));
    this.usoEnviado = assinatura;
    this.usoEnviadoEm = t;
    // provedor: os dois (temPosse olha a posse do provedor da conta)
    for (const c of Object.values(this.estado.contas)) {
      const pontos = this.estado.historico[c.id] ?? [];
      if (pontos.length && temPosse(c)) this.historicoEnviado.set(c.id, pontos[pontos.length - 1]!.t);
    }
  }

  /** Varre as transcrições e manda os agregados que mudaram. */
  async registro(orcamentoMs = 20_000): Promise<void> {
    if (this.emRegistro) return;
    this.emRegistro = true;
    try {
      await this.contador.varrer(orcamentoMs);
      await this.varrerOutros(orcamentoMs);
      const nuvem = this.d.nuvem;
      if (!nuvem || this.online === false) return;
      const contaNuvem = (id: string) => this.estado.contas[id]?.contaId ?? null;
      // 0.20.1: depois de ligar, o registro do disco pode estar até REGISTRO_GRAVAR_S atrás, e a nuvem grava o valor de
      // cada hora por cima do que tinha: até a primeira varredura inteira, nada vai (o uso cairia no painel por um ciclo)
      for (let i = 0; i < 20 && this.contador.completo; i++) {
        const lote = this.contador.paraNuvem(contaNuvem);
        if (!lote.linhas.length && !lote.sessoes.length) break;
        const r = await nuvem.relatarTokens(lote.linhas, lote.sessoes);
        if (!r.ok) break;
        this.contador.confirmarEnvio(lote.chaves, lote.ids);
      }
      this.contador.salvarNoRitmo();
      await this.relatarOutros(nuvem);
      await this.relatarAgentes(nuvem);
      await this.relatarSecoes(nuvem);
    } catch (e) {
      this.d.log.erro(`registro de uso: ${(e as Error).message}`);
    } finally {
      this.emRegistro = false;
    }
  }

  /** Lê as sessões do Codex e do Antigravity (0.30.0). Um erro aqui não segura o registro do Claude. */
  private async varrerOutros(orcamentoMs: number): Promise<void> {
    try {
      await this.outros.varrer(orcamentoMs);
    } catch (e) {
      this.d.log.erro(`registro de uso (outros provedores): ${(e as Error).message}`);
    }
  }

  /**
   * Manda o uso dos outros assistentes (0.30.0), como o do Claude: só depois da primeira volta inteira e com o valor
   * inteiro de cada hora. A nuvem de antes da 0074 não tem a função: o pendente fica guardado e o agente tenta de novo
   * em 1 h, sem erro no registro. Falha aqui não segura o resto do registro.
   */
  private async relatarOutros(nuvem: Nuvem): Promise<void> {
    if (!this.outros.completo || this.d.relogio.agora() < this.semOutrosAte) return;
    try {
      for (let i = 0; i < 20; i++) {
        const lote = this.outros.paraNuvem();
        if (!lote.linhas.length) break;
        const r = await nuvem.relatarUsoProvedores(lote.linhas);
        if (!r.ok) break;
        this.outros.confirmarEnvio(lote.chaves);
      }
      this.outros.salvarNoRitmo();
    } catch (e) {
      if (e instanceof ErroNuvem && (e.codigo === "PGRST202" || e.codigo === "42883")) {
        this.semOutrosAte = this.d.relogio.agora() + 3600;
        this.d.log.info("uso dos outros provedores: a nuvem ainda não tem a função; tento de novo em 1 h");
        return;
      }
      this.d.log.erro(`registro de uso (outros provedores): ${(e as Error).message}`);
    }
  }

  /**
   * A troca vai à nuvem também com o id das contas lá (0.17.0): o "de" e o "para" do evento são os ids deste computador,
   * que o painel não conhece; com o id da nuvem, ele conta as trocas de cada empresa.
   */
  private comIdsDaNuvem(dados: Record<string, unknown> | undefined): Record<string, unknown> {
    const r: Record<string, unknown> = { ...(dados ?? {}) };
    const nuvem = (id: unknown) => (typeof id === "string" ? (this.estado.contas[id]?.contaId ?? null) : null);
    const para = nuvem(r.para);
    const de = nuvem(r.de);
    if (para) r.para_nuvem = para;
    if (de) r.de_nuvem = de;
    return r;
  }

  /**
   * Os agentes do OpenBot deste computador vão à nuvem (0.17.0): o painel liga a pasta de um agente a uma empresa pelo
   * título dele. Só a pasta (relativa à pessoal), o nome e o título; quando a lista muda, ou uma vez por hora.
   */
  private async relatarAgentes(nuvem: Nuvem): Promise<void> {
    if (!this.d.openbot?.agentes) return;
    const t = this.d.relogio.agora();
    if (t - this.agentesTentadoEm < 300) return; // no máximo a cada 5 min, também quando a nuvem recusa
    const lista = this.agentesOpenBot()
      .map((a) => ({ pasta: pastaNaNuvem(relativaAPessoal(a.pasta, this.d.c.home)), nome: a.nome, titulo: a.titulo, ...this.secoesDe(a) }))
      .filter((a) => a.pasta && a.pasta !== "~")
      .sort((a, b) => a.pasta.localeCompare(b.pasta));
    const assinatura = JSON.stringify(lista);
    if (!lista.length || (assinatura === this.agentesEnviados && t - this.agentesEnviadosEm < 3600)) return;
    this.agentesTentadoEm = t;
    try {
      const r = await nuvem.relatarAgentes(lista);
      if (r.ok) {
        this.agentesEnviados = assinatura;
        this.agentesEnviadosEm = t;
      }
    } catch (e) {
      // nuvem que ainda não tem a função (antes da 0036) ou fora do ar: tenta de novo no próximo ciclo
      this.d.log.info(`agentes do OpenBot: ${(e as Error).message}`);
    }
  }

  /**
   * As pastas da barra do OpenBot deste computador vão à nuvem (0.22.0), para o painel mostrar o nome de cada uma: só
   * com a última leitura boa (a lista troca a que a nuvem tinha, e uma barra que falhou tiraria as pastas de lá); quando
   * muda, ou uma vez por hora. A nuvem antes da 0050 recusa: tenta de novo em 5 min, sem atrapalhar o resto.
   */
  private async relatarSecoes(nuvem: Nuvem): Promise<void> {
    const ob = this.d.openbot;
    if (!ob?.pastas || ob.barraEstado?.() !== "ok") return;
    const t = this.d.relogio.agora();
    if (t - this.secoesTentadoEm < 300) return;
    const lista = ob
      .pastas()
      .map((p) => ({ id: p.id, nome: p.nome, pai: p.pai }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, 500);
    const assinatura = JSON.stringify(lista);
    if (assinatura === this.secoesEnviadas && t - this.secoesEnviadasEm < 3600) return;
    this.secoesTentadoEm = t;
    try {
      const r = await nuvem.relatarSecoes(lista);
      if (r.ok) {
        this.secoesEnviadas = assinatura;
        this.secoesEnviadasEm = t;
      }
    } catch (e) {
      this.d.log.info(`pastas do OpenBot: ${(e as Error).message}`);
    }
  }

  /**
   * Os agentes do OpenBot deste computador, lidos do banco dele (só leitura) no máximo a cada 5 min. As pastas deles
   * valem como projeto na contagem do uso (registro/pasta.ts), mesmo dentro de um repositório git.
   */
  private agentesOpenBot(): AgenteOpenBot[] {
    const ob = this.d.openbot;
    if (!ob?.agentes) return [];
    const t = this.d.relogio.agora();
    // a leitura dos agentes que falhou tenta de novo em 30 s, não em 5 min: até lá, a espera do lançador fica sem certeza.
    // A da barra também, mas só nos primeiros 10 min de falha (revisão 2): a conversa incerta espera só 3 min, e a falha
    // que passa disso quase nunca passa sozinha
    const ha = ob.barraFalhaHaMs?.() ?? null;
    const barraRuim = !!ob.barraEstado && ob.barraEstado() !== "ok" && (ha === null || ha < BARRA_DEPRESSA_MS);
    if (t - this.agentesLidosEm < (this.agentesFalhou || barraRuim ? 30 : 300)) return this.agentesLista;
    this.agentesLidosEm = t;
    try {
      this.agentesLista = ob.agentes();
      this.agentesFalhou = false;
    } catch {
      // plano B versão 2 (regra 1): a lista vazia tirava a pasta de um agente do projeto dele (a regra pelo título) e a
      // sessão abria na conta compartilhada. A última lista lida segue valendo até a próxima leitura dar certo.
      this.agentesFalhou = true;
    }
    const pastas = this.agentesLista.map((a) => a.pasta).sort();
    // a mesma lista (mesma referência) não limpa as respostas que o contador guardou
    if (pastas.join("\n") !== this.pastasDosAgentes.join("\n")) this.pastasDosAgentes = pastas;
    return this.agentesLista;
  }

  // ------------------------------------------------------------------------------------------------ ponte

  publico(): Record<string, unknown> {
    // 0.31.0: a espera pela prioridade do projeto também aparece no /api/estado e no /reveza (só com projeto baixa aqui)
    const prioridade = this.situacaoPrioridade(this.d.relogio.agora());
    return this.trocador.publico({
      // a versão do programa que está rodando: o instalador confere por ela que a versão nova subiu de verdade
      programa: VERSAO,
      sombra: this.d.sombra,
      nuvem: { ligada: this.comNuvem, online: this.online, semEntrar: this.semEntrar, computadorId: this.estado.nuvem.computadorId },
      cofre: !!this.chave,
      conexoes: [...this.logins.publico(), ...this.loginsAgy.publico()],
      credencial: { esperandoConta: this.esperandoConta() },
      modelo: this.estado.modeloEscrito ?? null,
      enxugar: this.estado.enxugar === true,
      trilhas: this.trilhas?.publico() ?? [],
      criticas: {
        ...(situacaoCriticas(this.estado, this.d.relogio.agora()) ?? { segurar: false, gatilho: this.estado.config.criticasGatilho }),
        ligada: this.estado.config.criticas === true,
        marcadas: Object.keys(this.estado.sessoesCriticas ?? {}).length,
      },
      ...(prioridade ? { prioridade } : {}),
    });
  }

  alvoPonte() {
    return {
      ativa: (consulta?: ConsultaAtiva | null) => {
        const e = this.estado;
        const c = e.ativa ? e.contas[e.ativa] : undefined;
        // `criticas`: só com a função ligada (o mod antigo ignora o campo), ou a espera da sessão pela prioridade do
        // projeto dela quando ela manda a pasta (0.22.4)
        const criticas = this.criticasDaSessao(consulta ?? null, this.d.relogio.agora());
        return {
          slug: e.ativa,
          email: c?.email ?? null,
          versao: e.versao,
          trocadaEm: e.trocadaEm,
          enxugar: e.enxugar === true,
          ...(criticas ? { criticas } : {}),
        };
      },
      critica: (corpo: Record<string, unknown>): Resposta => {
        const t = this.d.relogio.agora();
        // ligar, desligar e o gatilho: com nuvem, quem decide é o painel (a próxima busca escreveria por cima)
        if (typeof corpo.ligada === "boolean" || corpo.gatilho !== undefined) {
          if (this.comNuvem) return { status: 409, corpo: { ok: false, erro: "com nuvem, ligue e ajuste pelo painel (Troca automática, Sessões críticas)" } };
          const g = corpo.gatilho === undefined ? null : gatilhoValido(corpo.gatilho);
          if (corpo.gatilho !== undefined && g === null) return { status: 400, corpo: { ok: false, erro: "gatilho de 50 a 95" } };
          if (typeof corpo.ligada === "boolean") this.estado.config.criticas = corpo.ligada;
          if (g !== null) this.estado.config.criticasGatilho = g;
          this.salvar();
          this.vigiarCriticas(t);
        }
        if (corpo.sessao === undefined) {
          const marcas = this.estado.sessoesCriticas ?? {};
          const k = this.estado.config;
          return {
            status: 200,
            corpo: {
              ok: true,
              ligada: k.criticas === true,
              gatilho: k.criticasGatilho,
              segurar: situacaoCriticas(this.estado, t)?.segurar === true,
              sessoes: Object.entries(marcas).map(([sessao, em]) => ({ sessao, em })),
            },
          };
        }
        const sessao = sessaoValida(corpo.sessao);
        if (!sessao) return { status: 400, corpo: { ok: false, erro: "sessão inválida" } };
        if (typeof corpo.critica === "boolean") {
          if (marcarCritica(this.estado, sessao, corpo.critica, t)) {
            this.d.log.info(`sessão ${sessao.slice(0, 8)} ${corpo.critica ? "marcada como crítica" : "deixou de ser crítica"}`);
            this.salvar();
          }
        } else lembrarCritica(this.estado, sessao, t);
        return { status: 200, corpo: { ok: true, critica: sessaoCritica(this.estado, sessao) } };
      },
      aproveitar: (corpo: Record<string, unknown>): Resposta => {
        const k = this.estado.config;
        // ligar, desligar e o prazo: com nuvem, quem decide é o painel (a próxima busca escreveria por cima)
        if (typeof corpo.ligada === "boolean" || corpo.horas !== undefined) {
          if (this.comNuvem) return { status: 409, corpo: { ok: false, erro: "com nuvem, ligue e ajuste pelo painel (Troca automática, Sobra que vai renovar)" } };
          const h = corpo.horas === undefined ? null : horasDoAproveitar(corpo.horas);
          if (corpo.horas !== undefined && h === null) return { status: 400, corpo: { ok: false, erro: "prazo de 12 a 168 horas (número inteiro)" } };
          if (typeof corpo.ligada === "boolean") k.aproveitarVencer = corpo.ligada;
          if (h !== null) k.aproveitarHoras = h;
          this.salvar();
        }
        return { status: 200, corpo: { ok: true, ligada: k.aproveitarVencer === true, horas: horasDoAproveitar(k.aproveitarHoras) ?? 48 } };
      },
      devolverLogin: async (corpo: Record<string, unknown>): Promise<Resposta> => {
        const s = typeof corpo.segundos === "number" && Number.isFinite(corpo.segundos) ? Math.min(3600, Math.max(60, Math.round(corpo.segundos))) : 600;
        const como = (await this.loginGuardado?.devolver(s)) ?? "nada";
        if (como === "segue") {
          return { status: 409, corpo: { ok: false, erro: "o login da conta em uso segue guardado: a nuvem não confirmou que a conta ainda é deste computador" } };
        }
        return { status: 200, corpo: { ok: true, como } };
      },
      estado: () => this.publico(),
      trilha: async (corpo: Record<string, unknown>): Promise<Resposta> => {
        if (!this.trilhas) return { status: 200, corpo: { ok: true, trilha: null } };
        const cwd = typeof corpo.cwd === "string" && corpo.cwd.length <= 4096 && path.isAbsolute(corpo.cwd) ? corpo.cwd : null;
        if (!cwd) return { status: 400, corpo: { ok: false, erro: "cwd precisa ser um caminho absoluto" } };
        const pid = typeof corpo.pid === "number" && Number.isInteger(corpo.pid) && corpo.pid > 1 ? corpo.pid : null;
        const opcoes = { deNovo: corpo.deNovo === true, semConversa: corpo.semConversa === true };
        return { status: 200, corpo: await this.trilhas.pedir(cwd, pid, opcoes) };
      },
      trilhaAtiva: (corpo: Record<string, unknown>): Resposta => {
        const tr = this.trilhas?.daSessao(corpo) ?? null;
        // trilha desconhecida (a empresa saiu daqui): o mod lê a principal, como antes
        if (!tr) return { status: 404, corpo: { ok: false, erro: "trilha desconhecida neste computador" } };
        return { status: 200, corpo: this.trilhas!.ativa(tr) };
      },
      medida: (corpo: Record<string, unknown>): Resposta => {
        this.verRotina(corpo);
        // sessão de empresa separada (0.18.0): o uso dela entra na conta da trilha, nunca na da principal
        const tr = this.trilhas?.daSessao(corpo) ?? null;
        if (tr) {
          if (this.trilhas!.medida(tr, corpo)) this.fundo(this.comNuvem ? this.relatarUso() : this.agir());
          return { status: 200, corpo: { ok: true, outraConta: false } };
        }
        const entrou = this.trocador.medidaDaSessao(corpo);
        if (entrou) this.fundo(this.comNuvem ? this.relatarUso() : this.agir());
        // a sessão mede outra conta (o app de desktop com login próprio, um token no ambiente): o mod diz isso a ela
        const outraConta = this.trocador.sessaoDeOutraConta(corpo);
        if (outraConta) this.avisarSessaoDeOutraConta(String(corpo.sessao ?? "").slice(0, 80), corpo);
        // `conta`: o mod relê a conta da sessão mais cedo quando ela não está na em uso
        return { status: 200, corpo: { ok: true, outraConta, conta: this.trocador.contaDaSessao(corpo) } };
      },
      limite: (corpo: Record<string, unknown>): Resposta => {
        const sessao = String(corpo.sessao ?? "").slice(0, 80);
        this.verRotina(corpo);
        const tr = this.trilhas?.daSessao(corpo) ?? null;
        if (tr) {
          const r = this.trilhas!.limite(tr, corpo);
          if (sessao) this.contador.marcarParada(sessao);
          this.salvar();
          if (r.avisar) this.fundo(this.limiteTrilhaDepois(tr.empresa, r.avisar, sessao));
          if ((r.resposta.aguardarS || r.resposta.trocou) && corpo.tipo === "headless" && sessao) this.retomarHeadless(sessao);
          return { status: 200, corpo: r.resposta };
        }
        // a conta não roda o modelo da sessão (sem créditos de uso): marca a conta fora deste computador e troca
        const modelo = corpo.erro === "modelo" ? this.trocador.modeloDaSessao(corpo) : null;
        const r = modelo ?? this.trocador.limiteDaSessao(corpo);
        if (r.outraConta) {
          if (r.naoPegou) this.salvar();
          return { status: 200, corpo: { ok: true, versao: r.versao, outraConta: true, ...(r.naoPegou ? { naoPegou: r.naoPegou } : {}) } };
        }
        if (sessao) this.contador.marcarParada(sessao);
        this.salvar();
        if (r.anotado) this.fundo(modelo ? this.semModeloDepois(sessao, modelo.modelo) : this.limiteDepois(sessao));
        // sessão de terminal atrasada na troca, ou que parou na conta que acabou de sair: a troca já aconteceu, então ela
        // volta num processo novo, que lê o login, assim que o processo dela sair (ele mesmo pode seguir na conta nova; aí
        // ela não volta). Antes, a que parou com a troca já feita esperava a troca seguinte.
        if ((r.aguardarS || r.trocou) && corpo.tipo === "headless" && sessao) this.retomarHeadless(sessao);
        return { status: 200, corpo: { ok: true, versao: r.versao, trocou: r.trocou, ...(r.aguardarS ? { aguardarS: r.aguardarS } : {}) } };
      },
      fila: (sessao: string, acao: string): Resposta => {
        for (const f of this.estado.fila) {
          if (f.sessao !== sessao) continue;
          f.estado = acao === "descartar" ? "descartada" : "retomada";
          if (acao === "retomada") this.trocador.evento("retomada", `A sessão ${sessao.slice(0, 8)} voltou a trabalhar na conta nova.`, { sessao });
        }
        this.salvar();
        return { status: 200, corpo: { ok: true } };
      },
      trocar: async (corpo: Record<string, unknown>): Promise<Resposta> => {
        const email = String(corpo.email ?? "").trim().toLowerCase();
        const id = this.trocador.contaPorEmail(email);
        if (!id) return { status: 404, corpo: { ok: false, erro: "conta desconhecida neste computador" } };
        if (this.comNuvem && corpo.local !== true) {
          return { status: 409, corpo: { ok: false, erro: "com a nuvem ligada, quem decide a conta é o painel (Trocar agora); use --local para forçar" } };
        }
        if (this.d.sombra) return { status: 409, corpo: { ok: false, erro: "modo sombra: o agente não troca" } };
        // 0.21.0: a conta esgotada fica em espera; nem o pedido à mão a põe em uso (o mesmo do Trocar agora do painel)
        if (id !== this.estado.ativa && esgotada(this.estado.contas[id]!, this.d.relogio.agora())) {
          return { status: 409, corpo: { ok: false, erro: "conta esgotada: espere a janela renovar" } };
        }
        if (id !== this.estado.ativa && this.trilhas?.segurandoPrincipal()) {
          return { status: 409, corpo: { ok: false, erro: "uma sessão de projeto está rodando na conta em uso: feche essa sessão antes de trocar" } };
        }
        // Nem o --local pega a conta que está com outro computador (atribuída a ele ou na posse dele): os dois renovariam
        // o mesmo login, e a renovação de um apaga o do outro (09/11/2026: a VPS pegou assim a conta do AIR, que ficou
        // pedindo login). Livre, a cópia mais nova do cofre vem antes da troca. Sem rede para conferir, segue o pedido.
        if (this.comNuvem && this.posse && this.estado.contas[id]!.contaId && id !== this.estado.ativa) {
          const livre = await this.posse.com(id, "leitura", async () => true).catch((e: Error) => {
            // parou no meio da conferência: a posse já não é daqui, e a conta pode ser de outro computador agora
            if (e instanceof ForaDoPrazo || e instanceof CopiaNaoConferida) return e;
            this.d.log.info(`[troca] não conferi com a nuvem se ${email} está livre (${e.message}); troco porque foi pedido com --local`);
            return true;
          });
          if (livre instanceof ForaDoPrazo) {
            return { status: 409, corpo: { ok: false, erro: `a conferência de ${email} com a nuvem não terminou; tente de novo daqui a pouco` } };
          }
          // a cópia daqui pode ser a que já não renova: pô-la em uso deixaria as sessões sem login
          if (livre instanceof CopiaNaoConferida) {
            return { status: 409, corpo: { ok: false, erro: `não troquei para ${email}: ${livre.message}; tente de novo daqui a pouco` } };
          }
          if (livre !== true) {
            return { status: 409, corpo: { ok: false, erro: `${email} está com outro computador: trocar aqui faria os dois renovarem o mesmo login, e um deles ficaria sem login` } };
          }
        }
        const r = await this.trocador.trocar(id, "pedido pela linha de comando");
        if (r.ok && r.de && r.de !== id) this.saiuPorFora(this.posse, r.de);
        return { status: r.ok ? 200 : 400, corpo: { ok: r.ok, erro: r.erro ?? null } };
      },
      atualizar: async (): Promise<Resposta> => {
        await this.atualizarTudo();
        return { status: 200, corpo: { ok: true } };
      },
      conectar: (corpo: Record<string, unknown>): Resposta => {
        if (this.d.sombra) return { status: 409, corpo: { ok: false, erro: "modo sombra: o agente não conecta conta" } };
        const email = typeof corpo.email === "string" && corpo.email.trim() ? corpo.email.trim().toLowerCase() : null;
        if (email !== null && !EMAIL_VALIDO.test(email)) return { status: 400, corpo: { ok: false, erro: "e-mail inválido" } };
        this.fundo(this.esquecerRemovidas(true)); // como no pedido do painel
        const l = this.logins.iniciar(email);
        return { status: 200, corpo: { ok: true, id: l.id } };
      },
      codigoLogin: async (corpo: Record<string, unknown>): Promise<Resposta> => {
        const r = await this.logins.enviarCodigo(String(corpo.id ?? ""), String(corpo.codigo ?? ""));
        return { status: r.ok ? 200 : 400, corpo: r };
      },
      adotar: async (): Promise<Resposta> => {
        const id = await this.trocador.conferirPrincipal();
        this.salvar();
        return { status: 200, corpo: { ok: !!id, conta: id ? this.estado.contas[id]!.email : null } };
      },
      consertar: async (corpo: Record<string, unknown>): Promise<Resposta> => {
        // só os consertos que precisam do agente rodando, pelo nome (a lista fechada); o resto roda no terminal
        if (corpo.item !== "credenciais" && corpo.item !== "contas") return { status: 400, corpo: { ok: false, erro: "conserto desconhecido" } };
        const r = corpo.item === "contas" ? await this.consertarContas() : await this.consertarCredencial();
        if (r.ok) this.trocador.evento("info", `Conserto pelo terminal: ${r.texto}.`);
        return { status: 200, corpo: r };
      },
      som: async (corpo: Record<string, unknown>): Promise<Resposta> => {
        if (typeof corpo.ligado === "boolean") {
          this.estado.config.som = corpo.ligado;
          this.salvar();
        }
        const tocou = corpo.testar === true ? await this.somDaTroca(true) : null;
        return { status: 200, corpo: { ok: true, ligado: this.estado.config.som !== false, tocou } };
      },
      resumo: (corpo: Record<string, unknown>): Resposta => {
        // { tokens: 100000..1000000 } liga ou muda; { tokens: false } desliga (o agente tira o que escreveu); {} só lê
        if (corpo.tokens === false) this.estado.config.resumo = false;
        else if (corpo.tokens !== undefined) {
          const n = Number(corpo.tokens);
          if (!Number.isInteger(n) || n < RESUMO_MINIMO || n > RESUMO_MAXIMO) {
            return { status: 400, corpo: { ok: false, erro: "o resumo vai de 100 mil a 1 milhão de tokens (ex.: 180k), ou desligar" } };
          }
          this.estado.config.resumo = n;
        }
        this.salvar();
        this.aplicarResumo();
        const conta = this.estado.ativa ? this.estado.contas[this.estado.ativa] : null;
        return {
          status: 200,
          corpo: {
            ok: true,
            tokens: this.estado.config.resumo ?? false,
            emUso: this.estado.resumoEscrito ?? null,
            contaGrande: contaGrande(conta),
            conta: conta?.email ?? null,
          },
        };
      },
      sessaoErro: (corpo: Record<string, unknown>): Resposta => {
        // a sessão que travou com "Prompt is too long" (o mod manda): fica nos eventos, com o tamanho da conversa, para
        // dar para saber depois por que travou (13/10/2026: sem isso, foi preciso ler as transcrições do computador)
        const sessao = String(corpo.sessao ?? "").slice(0, 80);
        const tokens = Number(corpo.tokens);
        const janela = Number(corpo.janela);
        const mil = (n: number) => (Number.isFinite(n) && n > 0 ? `${Math.round(n / 1000)} mil` : "?");
        const agora = this.d.relogio.agora();
        if (corpo.tipo !== "contexto" || (this.errosAvisados.get(sessao) ?? 0) > agora - 600) return { status: 200, corpo: { ok: true } };
        this.errosAvisados.set(sessao, agora);
        this.trocador.evento("erro", `Uma sessão parou com "Prompt is too long": conversa em ${mil(tokens)} de ${mil(janela)} tokens.`, {
          sessao: sessao.slice(0, 8),
        });
        return { status: 200, corpo: { ok: true } };
      },
    };
  }

  /** A conta não roda o modelo da sessão: a nuvem marca e decide na hora (agente_sem_modelo); sem nuvem, decide aqui. */
  private async semModeloDepois(sessao: string, modelo: string): Promise<void> {
    if (this.d.sombra) {
      this.d.log.faria(`marcar a conta em uso sem o ${modelo} e trocar de conta (sessão ${sessao.slice(0, 8)})`);
      return;
    }
    if (!this.comNuvem) return this.agir(true);
    const ativa = this.estado.ativa;
    const contaId = ativa ? this.estado.contas[ativa]?.contaId : null;
    if (!contaId) return;
    try {
      const r = await this.d.nuvem!.semModelo(contaId, modelo, sessao || null);
      if (!r.trocou) this.d.log.info(`a conta em uso não roda o ${modelo} e não há outra livre: a sessão segue no modelo padrão`);
      await this.busca();
    } catch (e) {
      this.d.log.erro(`avisar à nuvem a conta sem o ${modelo}: ${(e as Error).message}`);
    }
  }

  /** O limite de uma sessão decide na hora: na nuvem (agente_limite) ou aqui, sem nuvem. */
  /** Uma sessão de trilha bateu o limite: a nuvem marca a conta cheia e troca a da trilha; a busca aplica. */
  private async limiteTrilhaDepois(empresa: string, contaId: string, sessao: string): Promise<void> {
    if (this.d.sombra) {
      this.d.log.faria(`avisar o limite da sessão ${sessao.slice(0, 8)} e trocar a conta da trilha`);
      return;
    }
    try {
      await this.d.nuvem!.limite(contaId, sessao || null);
      await this.trilhas!.busca();
    } catch (e) {
      this.d.log.erro(`avisar o limite da trilha ${empresa.slice(0, 8)} à nuvem: ${(e as Error).message}`);
    }
  }

  private async limiteDepois(sessao: string): Promise<void> {
    if (this.d.sombra) {
      this.d.log.faria(`avisar o limite da sessão ${sessao.slice(0, 8)} e trocar de conta`);
      return;
    }
    if (!this.comNuvem) return this.agir(true);
    const ativa = this.estado.ativa;
    const contaId = ativa ? this.estado.contas[ativa]?.contaId : null;
    if (!contaId) return;
    try {
      await this.d.nuvem!.limite(contaId, sessao || null);
      await this.busca();
    } catch (e) {
      this.d.log.erro(`avisar o limite à nuvem: ${(e as Error).message}`);
    }
  }
}

const SESSAO_VALIDA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** HH:MM no relógio deste computador. */
function horaLocal(epoch: number): string {
  const d = new Date(epoch * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Origens (`entrypoint` da transcrição) do próprio assistente: o terminal e o `claude -p`, que é também o que a retomada
 * do Reveza grava. Qualquer outra é de um programa que abriu a conversa por conta própria (o OpenBot grava "openbot",
 * um app pelo SDK grava "sdk-ts" ou "sdk-py") e que a reabre ele mesmo na conta nova.
 */
const ORIGENS_DO_ASSISTENTE = new Set(["cli", "sdk-cli"]);

/** A pasta dos agentes do OpenBot (`<home>/OpenBot/Agents/<agente>`): conversa que roda lá é do OpenBot, com ou sem a marca. */
const PASTA_AGENTES_OPENBOT = ["OpenBot", "Agents"];

export interface SessaoLida {
  /** A pasta em que a sessão rodou. */
  cwd: string;
  /** O programa que abriu a conversa e a reabre sozinho, ou null quando é do próprio assistente. */
  programa: string | null;
}

function programaDaPasta(cwd: string, home: string | undefined): string | null {
  if (!home) return null;
  const rel = path.relative(path.join(home, ...PASTA_AGENTES_OPENBOT), cwd);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel) ? "openbot" : null;
}

/** A transcrição é lida de pedaço em pedaço, até este teto, à procura da pasta em que a sessão rodou. */
const PEDACO_SESSAO = 256 * 1024;
const TETO_SESSAO = 32 * 1024 * 1024;

/** As linhas inteiras de cada pedaço do arquivo; a que passa de um pedaço para o outro sai inteira no pedaço em que acaba. */
function* linhasPorPedaco(fd: number): Generator<Buffer[]> {
  const buf = Buffer.alloc(PEDACO_SESSAO);
  let cortada: Buffer[] = [];
  for (let pos = 0; pos < TETO_SESSAO; ) {
    const n = fs.readSync(fd, buf, 0, buf.length, pos);
    if (n <= 0) break;
    pos += n;
    const linhas: Buffer[] = [];
    let de = 0;
    for (let fim = buf.indexOf(10, de); fim >= 0 && fim < n; fim = buf.indexOf(10, de)) {
      linhas.push(Buffer.concat([...cortada, buf.subarray(de, fim)]));
      cortada = [];
      de = fim + 1;
    }
    if (de < n) cortada.push(Buffer.from(buf.subarray(de, n)));
    yield linhas;
  }
  if (cortada.length) yield [Buffer.concat(cortada)];
}

/** O Claude Code gravou a transcrição desta sessão neste computador? */
export function temTranscricao(projetos: string, sessao: string): boolean {
  if (!SESSAO_VALIDA.test(sessao)) return false;
  try {
    return fs.readdirSync(projetos).some((p) => fs.existsSync(path.join(projetos, p, `${sessao}.jsonl`)));
  } catch {
    return false;
  }
}

/**
 * A pasta em que a sessão rodou e quem a abriu, pelos campos `cwd` e `entrypoint` do começo da transcrição em
 * ~/.claude/projects/<pasta>/<sessão>.jsonl (as primeiras linhas são de quem criou a conversa; as da retomada vêm depois).
 * Conversa que começa com muito texto (anexo, instruções compridas) só grava a pasta depois dos primeiros 256 KB: parar
 * ali perdia a retomada dela, então a leitura segue até achar a pasta.
 */
export function lerSessao(projetos: string, sessao: string, home?: string): SessaoLida | null {
  if (!SESSAO_VALIDA.test(sessao)) return null;
  let pastas: string[];
  try {
    pastas = fs.readdirSync(projetos);
  } catch {
    return null;
  }
  for (const p of pastas) {
    const arq = path.join(projetos, p, `${sessao}.jsonl`);
    if (!fs.existsSync(arq)) continue;
    const fd = fs.openSync(arq, "r");
    let cwd: string | null = null;
    let programa: string | null = null;
    try {
      for (const linhas of linhasPorPedaco(fd)) {
        for (const linha of linhas) {
          // só interpreta a linha que pode responder (uma linha sozinha chega a vários MB)
          if (!linha.includes('"cwd"') && !linha.includes('"entrypoint"')) continue;
          try {
            const j = JSON.parse(linha.toString("utf8")) as { cwd?: unknown; sessionId?: unknown; entrypoint?: unknown };
            if (j.sessionId !== sessao) continue;
            if (!cwd && typeof j.cwd === "string" && path.isAbsolute(j.cwd)) cwd = j.cwd;
            if (!programa && typeof j.entrypoint === "string" && j.entrypoint && !ORIGENS_DO_ASSISTENTE.has(j.entrypoint)) {
              programa = j.entrypoint.replace(/[^\w.-]/g, "").slice(0, 40) || "outro programa";
            }
          } catch {
            /* linha pela metade (o assistente ainda a grava) ou que não é JSON */
          }
        }
        if (cwd) break;
      }
    } finally {
      fs.closeSync(fd);
    }
    if (cwd) return { cwd, programa: programa ?? programaDaPasta(cwd, home) };
  }
  return null;
}

/** A pasta em que a sessão rodou, pelo campo `cwd` da transcrição em ~/.claude/projects/<pasta>/<sessão>.jsonl. */
export function cwdDaSessao(projetos: string, sessao: string): string | null {
  return lerSessao(projetos, sessao)?.cwd ?? null;
}
