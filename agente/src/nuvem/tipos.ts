// O que o agente pede à nuvem: as funções `agente_*` do banco (nuvem/migracoes/0002_agente.sql). Só de dentro para
// fora. Binário (cofre, ligação) vai e volta em base64.

import type { TipoJanela } from "../anthropic.js";
import type { Sistema } from "../config.js";

export interface CofreNuvem {
  cifrado: Buffer;
  nonce: Buffer;
  versao: number;
  expira_em: string | null;
}

export interface Atribuicao {
  conta_id: string | null;
  email: string | null;
  motivo: string;
  versao: number;
  /** O modelo do Claude Code nesta conta (0025). Null: o agente não mexe; undefined: nuvem de antes da 0025. */
  modelo?: string | null;
}

export interface ComandoNuvem {
  id: number;
  acao: string;
  corpo: Record<string, unknown>;
  /** A nuvem não manda: quem expira o comando velho é ela (2 min). */
  criado_em?: string;
}

export interface RespostaOla {
  computador_id: string | null;
  atribuicao: Atribuicao | null;
  /** A atribuição do provedor agy (0057). Undefined: nuvem de antes da v3, e o agente segue no ciclo local do agy. */
  atribuicao_agy?: Atribuicao | null;
  config: Record<string, unknown>;
  comandos: ComandoNuvem[];
  ligacao_pendente: boolean;
  /** Pedidos de computador novo abertos (0019): mais de um ao mesmo tempo, todos são recusados. */
  ligacoes: PedidoLigacao[];
  /** Saída enxuta ligada neste computador (0025). */
  enxugar: boolean;
  /** Alguma empresa está marcada "separar" (0039): o agente lê as regras e cuida das trilhas. Undefined: nuvem antiga. */
  trilhas?: boolean;
}

/** Uma empresa marcada "separar" e as regras de pasta das empresas assim (0039, agente_empresas). */
export interface EmpresaSeparada {
  id: string;
  nome: string;
  /** Roda só nas contas marcadas (0044): sem conta, a sessão não abre em outra. Undefined: nuvem antiga. */
  estrita?: boolean;
  /** As contas da unidade estrita (0044): a principal que já está numa delas serve à sessão. */
  contas?: string[];
}
export interface RegraEmpresa {
  /** "secao" (0.22.0): o padrão é o id de uma pasta da barra do OpenBot deste computador. */
  tipo: "pasta" | "titulo" | "secao";
  padrao: string;
  empresa: string;
}
export interface RespostaEmpresas {
  empresas: EmpresaSeparada[];
  regras: RegraEmpresa[];
}
/** A prioridade efetiva (herdada no subprojeto) de cada projeto que roda neste computador (0052, agente_prioridades). */
export interface ProjetoPrioridade {
  id: string;
  nome: string;
  prioridade: "alta" | "normal" | "baixa";
}
export interface RespostaPrioridades {
  projetos: ProjetoPrioridade[];
  regras: RegraEmpresa[];
}

/**
 * A leitura de uso que a nuvem tem de uma conta (0061, agente_uso_contas), com as datas já em segundos. `com`: o nome do
 * outro computador que está com ela agora (nulo: ninguém, ou este). Só para mostrar; nunca entra na decisão.
 */
export interface UsoContaNuvem {
  conta_id: string;
  janelas: { tipo: TipoJanela; pct: number | null; resetEm: number | null; lidoEm: number; fonte: "sessao" | "api" }[];
  com: string | null;
}

/** A conta de uma trilha (empresa) deste computador (0039, agente_trilhas). */
export interface TrilhaNuvem {
  empresa: string;
  conta_id: string;
  email: string | null;
  versao: number;
  motivo: string;
  modelo?: string | null;
}

/** Chave pública ECDH P-256 em JWK, só o que importa. */
export interface ChavePublica {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
}

/** Coordenada de P-256 em base64url: 32 bytes = 43 caracteres. */
export function chavePublicaValida(v: unknown): ChavePublica | null {
  if (!v || typeof v !== "object") return null;
  const j = v as Record<string, unknown>;
  const coord = (x: unknown) => typeof x === "string" && /^[A-Za-z0-9_-]{43}$/.test(x);
  if (j.kty !== "EC" || j.crv !== "P-256" || !coord(j.x) || !coord(j.y)) return null;
  return { kty: "EC", crv: "P-256", x: j.x as string, y: j.y as string };
}

/** A chave do cofre cifrada para a chave pública do computador novo (ECDH efêmero + HKDF-SHA256 + AES-256-GCM). */
export interface EnvelopeChave {
  efemera: ChavePublica;
  iv: string;
  cifrado: string;
}

/** Um computador novo pedindo para entrar, como quem tem a chave do cofre vê. */
export interface PedidoLigacao {
  computador_id: string;
  publica: ChavePublica;
  pedido_em: string | null;
  expira_em: string | null;
  /** A janela abre aqui (o painel escolheu este computador). */
  para_mim: boolean;
  /** Quando o painel escolheu (escolher de novo abre a janela de novo). */
  aprovador_em: string | null;
  /** A língua da janela (a do painel que escolheu). */
  idioma: "pt-BR" | "en";
}

/** O que o computador novo vê do pedido dele. */
export interface RespostaReceber {
  estado: "sem_pedido" | "esperando" | "entregue" | "recusado" | "vencido" | "lido";
  envelope: EnvelopeChave | null;
  impressao: string | null;
  motivo: string | null;
  expira_em: string | null;
  aprovador: string | null;
}

export type MotivoRecusa = "recusado_na_tela" | "dois_pedidos" | "codigo_errado";

export type MotivoPosse = "uso" | "leitura" | "renovacao" | "login";

export interface JanelaNuvem {
  conta_id: string;
  tipo: string;
  pct: number | null;
  reset_em: string | null;
  fonte: "sessao" | "api";
}

export interface PontoNuvem {
  conta_id: string;
  em: string;
  p5: number | null;
  p7: number | null;
}

export interface LinhaTokens {
  hora: string;
  conta_id: string | null;
  projeto: string;
  /** A raiz do git, relativa à pasta pessoal (nuvem 0036; "" no uso de antes). */
  pasta: string;
  modelo: string;
  respostas: number;
  entrada: number;
  saida: number;
  cache_escrita: number;
  cache_leitura: number;
  usd: number;
  /** Agentes que começaram nesta hora (nuvem 0030; a nuvem antiga ignora o campo). */
  agentes: number;
}

/** Uma hora de uso de outro assistente (nuvem 0073): sem conta, com o provedor ("openai", "gemini"). */
export interface LinhaUsoProvedor {
  hora: string;
  provedor: string;
  projeto: string;
  pasta: string;
  modelo: string;
  respostas: number;
  entrada: number;
  saida: number;
  cache_escrita: number;
  cache_leitura: number;
  usd: number;
}

export interface SessaoNuvem {
  id: string;
  projeto: string;
  pasta: string;
  inicio: string | null;
  fim: string | null;
  respostas: number;
  tokens: number;
  usd: number;
  agentes: number;
  contas: string[];
  modelos: string[];
}

/** Um agente do OpenBot deste computador (0.17.0): a pasta de trabalho, relativa à pessoal, o nome e o título. */
export interface AgenteNuvem {
  pasta: string;
  nome: string;
  titulo: string;
  /**
   * As pastas da barra do OpenBot em que o agente está, da raiz até a dele (ids; 0.22.0). null: a barra não foi lida
   * agora (a nuvem mantém a cadeia que tinha). Sem o campo: OpenBot sem a barra (a nuvem guarda vazia).
   */
  secoes?: string[] | null;
}

/** Uma pasta da barra do OpenBot deste computador (0.22.0, agente_relatar_secoes). */
export interface SecaoNuvem {
  id: string;
  nome: string;
  pai: string | null;
}

/** Tipos de evento que a nuvem aceita do agente. */
export const TIPOS_EVENTO_NUVEM = new Set(["troca", "aviso", "limite", "retomada", "conexao", "erro", "info"]);

/** O `codigo` do `ErroNuvem` quando este computador não entrou na nuvem: recusado de verdade, ou barrado por excesso de pedidos. */
export const LOGIN_RECUSADO = "auth";
export const LOGIN_BARRADO = "auth_espera";

/** Erro de rede ou do servidor: o agente mantém a conta atual e tenta de novo na próxima busca. */
export class ErroNuvem extends Error {
  constructor(
    mensagem: string,
    readonly semRede: boolean,
    readonly codigo?: string,
  ) {
    super(mensagem);
  }
}

export interface Nuvem {
  registrar(nome: string, sistema: Sistema, versao: string): Promise<{ computador_id: string }>;
  /** `provedores` (0.25.0): o que o computador roda; a nuvem só dá conta do agy a quem diz que roda o agy. */
  ola(versao: string, diagnostico: Record<string, unknown> | null, contaLocal: string | null, organizacaoId: string | null,
    provedores?: string[] | null): Promise<RespostaOla>;
  pegarPosse(contaId: string, motivo: MotivoPosse, segundos: number): Promise<{ ok: boolean; erro: string | null; cofre: CofreNuvem | null }>;
  devolverCofre(
    contaId: string,
    cifrado: Buffer,
    nonce: Buffer,
    versaoAnterior: number,
    expiraEm: string | null,
  ): Promise<{ ok: boolean; versao: number | null; erro: string | null }>;
  soltarPosse(contaId: string): Promise<{ ok: boolean }>;
  registrarConta(
    email: string,
    organizacao: string | null,
    plano: string | null,
    nivel: string | null,
    cifrado: Buffer,
    nonce: Buffer,
    expiraEm: string | null,
    organizacaoId: string | null,
    accountUuid: string | null,
    /** O provedor da conta (0057). Opcional: quem não manda registra como 'claude', como sempre foi. */
    provedor?: "claude" | "agy",
  ): Promise<{ ok: boolean; conta_id: string | null; versao: number | null; erro: string | null }>;
  relatarUso(janelas: JanelaNuvem[], historico: PontoNuvem[]): Promise<{ ok: boolean }>;
  relatarTokens(linhas: LinhaTokens[], sessoes: SessaoNuvem[]): Promise<{ ok: boolean }>;
  /** O uso da OpenAI e do Gemini (0.30.0, nuvem 0074). A nuvem de antes não tem a função: PGRST202/42883. */
  relatarUsoProvedores(linhas: LinhaUsoProvedor[]): Promise<{ ok: boolean }>;
  /**
   * Até quando vale o login de cada conta (0.34.0, nuvem 0078): só a data, com a versão do cofre de onde ela foi lida. A nuvem
   * de antes não tem a função: PGRST202/42883.
   */
  loginAte?(lista: { conta_id: string; versao: string; ate: string }[]): Promise<{ ok: boolean }>;
  /** Os agentes do OpenBot deste computador (0.17.0): o painel liga a pasta de cada um a uma empresa pelo título. */
  relatarAgentes(lista: AgenteNuvem[]): Promise<{ ok: boolean }>;
  /** As pastas da barra do OpenBot deste computador (0.22.0): a lista inteira troca a que a nuvem tinha. */
  relatarSecoes(lista: SecaoNuvem[]): Promise<{ ok: boolean }>;
  limite(contaId: string, sessao: string | null): Promise<{ ok: boolean; trocou: boolean; versao: number | null }>;
  /** As empresas separadas e as regras delas (0039). */
  empresas(): Promise<RespostaEmpresas>;
  /**
   * A prioridade dos projetos que rodam neste computador e as regras de pasta de todos eles (0052). Lista vazia quando
   * nenhum é diferente de normal. Opcional: quem não tem (um falso de teste antigo) fica sem prioridade.
   */
  prioridades?(): Promise<RespostaPrioridades>;
  /** A leitura de uso que a nuvem tem de cada conta (0061). Opcional: quem não tem (um falso antigo) não mostra. */
  usoDasContas?(): Promise<UsoContaNuvem[]>;
  /** As trilhas com sessão neste computador (até 50 empresas) e a conta de cada uma (0039). */
  trilhas(empresas: string[]): Promise<{ ok: boolean; trilhas: TrilhaNuvem[] }>;
  /** As unidades com sessão viva no login da principal (0044): a conta em uso não sai enquanto o aviso se renovar. */
  segurarPrincipal(empresas: string[]): Promise<{ ok: boolean; segura: boolean; unidades: string[]; conta?: string }>;
  /** A conta em uso não roda o modelo da sessão (0028): fora da escolha deste computador por 6 horas, e decide na hora. */
  semModelo(contaId: string, modelo: string, sessao: string | null): Promise<{ ok: boolean; trocou: boolean; versao: number | null }>;
  /** As contas que o painel removeu (0031), para apagar a cópia do login que este computador guarda delas. */
  contasRemovidas(): Promise<{ conta_id: string; email: string }[]>;
  reservarComando(id: number): Promise<{ ok: boolean; comando: ComandoNuvem | null }>;
  responderComando(id: number, http: number, resposta: Record<string, unknown>): Promise<{ ok: boolean }>;
  evento(tipo: string, texto: string, dados: Record<string, unknown>): Promise<{ ok: boolean }>;
  /** Avisa a nuvem que a conta perdeu (ou recuperou) o login neste computador; só vale para conta na mão. */
  marcarLogin(contaId: string, precisa: boolean): Promise<{ ok: boolean }>;
  /**
   * 0.28.0: grava a cópia cifrada do login próprio deste computador (cofre próprio da conta e do computador), com a
   * versão anterior. Opcional: quem não tem (um falso antigo) não grava, e a conta segue só com a cópia local.
   */
  gravarLoginProprio?(
    contaId: string,
    cifrado: Buffer,
    nonce: Buffer,
    versaoAnterior: number,
    expiraEm: string | null,
    /** a organização do login (a nuvem recusa o de outra organização da conta) */
    organizacaoId?: string | null,
  ): Promise<{ ok: boolean; versao: number | null; erro: string | null }>;
  /** 0.28.0: o login próprio deste computador caiu (ou voltou); nunca marca a conta para os outros computadores. */
  marcarLoginProprio?(contaId: string, precisa: boolean): Promise<{ ok: boolean; erro: string | null }>;
  /**
   * 0.32.0: levanta ou baixa a marca de que o login da conta em uso está guardado com o agente (0076). `ok` ao baixar: a
   * conta ainda é deste computador. `ordem` cresce a cada pedido: um atrasado na rede não vale mais que o seguinte.
   */
  loginGuardado?(contaId: string, versao: number, guardado: boolean, ordem: number): Promise<{ ok: boolean; versao: number | null; ordem: number | null; erro: string | null }>;
  /** Frase de emergência (computador já ativo que perdeu a chave): quem tem a chave publica, o outro busca. */
  ligacaoPublicar(embrulho: Buffer, sal: Buffer): Promise<{ ok: boolean; expira_em: string | null }>;
  ligacaoBuscar(): Promise<{ embrulho: Buffer; sal: Buffer } | null>;
  /** Computador novo (identidade pendente): registra a chave pública dele, uma vez só. */
  ligacaoPedir(publica: ChavePublica): Promise<{ computador_id: string; expira_em: string | null }>;
  /** Computador novo: o andamento do pedido; a chave entregue vem uma vez só. */
  ligacaoReceber(): Promise<RespostaReceber>;
  /** Quem tem a chave do cofre: os pedidos abertos. */
  ligacoesAbertas(): Promise<PedidoLigacao[]>;
  ligacaoEntregar(computadorId: string, publica: ChavePublica, envelope: EnvelopeChave): Promise<{ ok: boolean; erro: string | null }>;
  ligacaoRecusar(computadorId: string, motivo: MotivoRecusa): Promise<{ ok: boolean }>;
  /** Grava a impressão da chave do cofre se a instalação ainda não tem (null só lê); devolve a da instalação. */
  cofreImpressao(impressao: string | null): Promise<string | null>;
  /** Hora do servidor (epoch s), para o `doctor` conferir o relógio. */
  horaDoServidor(): Promise<number | null>;
  /** Atualizar sozinho: pede a vez (um computador por vez). `motivo` diz por que não (desligado, outro, falhou...). */
  vezDeAtualizar(de: string, para: string): Promise<{ pode: boolean; motivo: string | null }>;
  /** Como terminou a atualização sozinha deste computador (libera a vez, ou para os outros e vira alerta). */
  resultadoAtualizacao(para: string, estado: "concluida" | "falhou" | "nao_comecou", motivo: string | null): Promise<{ ok: boolean }>;
  /**
   * As migrações que a nuvem já aplicou: os nomes e o resumo de cada uma (hashes null numa nuvem de antes da 0.3.1). Null
   * quando a nuvem não tem o registro; erro com código
   * PGRST202/42883 quando ela é de antes da 0.2.1 (sem a função).
   */
  migracoesAplicadas(): Promise<{ nomes: string[]; hashes: Record<string, string> | null } | null>;
  /** Atualização completa (0021): guarda os dois tokens cifrados com a chave do cofre (com a impressão dela). */
  credenciaisGuardar(supabase: TokenNuvem, vercel: TokenNuvem, impressao: string): Promise<{ ok: boolean }>;
  /** Os tokens cifrados (só computador ativo lê; sem a chave do cofre, não abre). */
  credenciaisLer(): Promise<{ supabase: (TokenNuvem & { gravadoEm: string | null }) | null; vercel: (TokenNuvem & { gravadoEm: string | null }) | null }>;
  credenciaisApagar(): Promise<{ ok: boolean }>;
  /** Os dados do painel na Vercel (projeto e equipe), para conferir o token da Vercel. Null: a nuvem ainda não sabe. */
  painelPublicacao(): Promise<{ projeto: string; equipe: string | null } | null>;
  /** A vez de publicar as funções e o painel da versão em que a nuvem está (um computador por vez). */
  vezDePublicar(para: string): Promise<{ pode: boolean; motivo: string | null; funcoes: boolean; painel: boolean }>;
  /** Como terminou a publicação (concluída marca o que está no ar; falhou vira alerta e segura os computadores). */
  resultadoPublicacao(para: string, estado: "concluida" | "falhou", motivo: string | null): Promise<{ ok: boolean }>;
}

/** Um token cifrado com a chave do cofre (AES-256-GCM; o dado associado diz qual token é). */
export interface TokenNuvem {
  cifrado: Buffer;
  nonce: Buffer;
}
