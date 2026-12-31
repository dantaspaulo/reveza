// O registro local do agente (~/.reveza/estado.json). Só e-mail, organização, números e caminhos: segredo nunca
// entra aqui (fica nas credenciais do sistema).

import * as fs from "node:fs";
import { gravarJson, lerJson, clonar } from "./util/arquivos.js";
import type { Janela, Perfil } from "./anthropic.js";
import { PROVEDOR_PADRAO, type Provedor } from "./credenciais/blob.js";
import type { EmpresaSeparada, RegraEmpresa } from "./nuvem/tipos.js";
import type { LoginGuardado } from "./guardado.js";

export type Fonte = "sessao" | "api" | null;

export interface ContaLocal {
  id: string;
  /** Id da conta na nuvem (uuid), quando a nuvem existe. */
  contaId: string | null;
  email: string;
  org: string | null;
  accountUuid: string | null;
  orgUuid: string | null;
  plano: string | null;
  tier: string | null;
  /** ~/.reveza/contas/<id>: o CLAUDE_CONFIG_DIR da conta. */
  pasta: string;
  /**
   * Qual assistente usa esta conta ("claude" ou "agy"). Campo novo: conta gravada sem ele é do Claude — ler sempre
   * por `provedorDe`, nunca direto, para o estado antigo seguir valendo sem migração.
   */
  provedor?: Provedor;
  pausada: boolean;
  precisaLogin: boolean;
  conectadaEm: number;
  janelas: Janela[];
  lidoEm: number | null;
  fonte: Fonte;
  tokenExpiraEm: number | null;
  erro: string | null;
  /** Versão do cofre a que a cópia local corresponde (null: a cópia local nunca foi ao cofre). */
  versaoCofre: number | null;
  /**
   * 0.28.0: o login desta pasta é o próprio deste computador (o "Entrar neste computador"), e não o comum que viaja pelo
   * cofre. Com ele, a conta nunca pega a posse, nunca recebe a cópia do cofre comum e nunca manda o login para lá: a
   * cópia cifrada vai só ao cofre próprio (conta, computador). Campo novo: sem ele, a conta é do login comum.
   */
  proprio?: boolean;
  /** Versão do cofre próprio a que a cópia local corresponde (0.28.0). */
  versaoProprio?: number | null;
  /**
   * 0.34.4: desde quando (epoch em segundos) um login feito aqui espera para ser guardado na nuvem: a conta está com outro computador, ou
   * a nuvem não respondeu. O agente tenta de novo sozinho.
   */
  loginEspera?: number | null;
}

export type TipoEvento = "troca" | "aviso" | "limite" | "retomada" | "conexao" | "erro" | "info" | "alerta";

export interface Evento {
  em: number;
  tipo: TipoEvento;
  texto: string;
  dados?: Record<string, unknown>;
}

export interface ItemFila {
  sessao: string;
  cwd: string;
  tipo: "interativa" | "headless";
  em: number;
  estado: "aguardando" | "retomada" | "descartada";
  conta: string | null;
  /**
   * Sessão sem tela que a retomada achou com processo vivo (o número dele): ela espera esse processo sair, e o ciclo
   * confere de novo. Quando ele sai, ela só volta se a conversa parou no limite.
   */
  vivo?: number;
  /**
   * A rotina que lançou a conversa sem tela (REVEZA_ROTINA no ambiente dela). Da mesma rotina só a passada mais nova
   * volta, e nenhuma se outra passada dela começou depois do corte: o relógio da rotina já seguiu.
   */
  rotina?: string;
  /**
   * Quando a troca (ou a volta da janela) liberou a sessão: dali em diante ela espera só a vez dela (uma retomada por
   * vez), e o prazo da fila conta até essa hora.
   */
  liberadaEm?: number;
  /** Quando a conta que encheu volta (o reset mais tardio das janelas cheias): sem troca, a sessão volta nessa hora. */
  voltaEm?: number;
  /** Quando o Reveza a retomou: a próxima sessão sem tela espera esta sair. */
  retomadaEm?: number;
  /** A trilha (empresa) em que a sessão roda: ela volta com o login da trilha, e é a troca da trilha que a libera. */
  trilha?: string;
}

export type Modo = "limiar" | "limite" | "rodizio";
export type OrdemRodizio = "aleatoria" | "menor_uso";

export interface ConfigLocal {
  auto: boolean;
  aviso: number;
  troca: number;
  modo: Modo;
  rodizio: { minutos: number; ordem: OrdemRodizio };
  retomarHeadless: boolean;
  esperaEntreTrocasS: number;
  intervaloS: number;
  /** Som do sistema quando este computador troca de conta. */
  som: boolean;
  /**
   * Resumo da conversa (autoCompactWindow do Claude Code) nas contas que não são 20x, em tokens; false: o agente não
   * mexe (ver resumo.ts).
   */
  resumo: number | false;
  /**
   * Sessões críticas (0.15.0, criticas.ts): sem conta com folga abaixo do gatilho, só as sessões marcadas seguem.
   * Desligada de fábrica.
   */
  criticas: boolean;
  /** O gatilho das sessões críticas, em % (50 a 95). */
  criticasGatilho: number;
  /**
   * Usar primeiro a conta que vai renovar (0.22.3, decisao.ts): entre as livres, a conta cuja semana renova dentro do
   * prazo e ainda tem folga vem antes. Só vale sem nuvem (com nuvem, quem escolhe é a nuvem). Desligada de fábrica.
   */
  aproveitarVencer: boolean;
  /** O prazo dessa renovação, em horas (12 a 168). */
  aproveitarHoras: number;
  /**
   * Prioridade por projeto (0.22.4, prioridade.ts): sem conta com folga abaixo deste gatilho, em % (30 a 95), as sessões
   * de projeto baixa esperam. Os projetos e a prioridade deles vêm da nuvem; sem nuvem, não há projetos.
   */
  prioridadeGatilho: number;
  /**
   * O computador fora do ar cede a conta com folga (0.32.0, guardado.ts): o token de renovação da conta em uso fica com o
   * agente, fora do alcance das sessões. Só com a nuvem mandando ligado; ausente, desligada (a de fábrica).
   */
  cederDormindo?: boolean;
}

export interface PontoHistorico {
  t: number;
  p5: number | null;
  p7: number | null;
}

export interface EstadoLocal {
  formato: 1;
  ativa: string | null;
  proxima: string | null;
  versao: number;
  trocadaEm: number;
  /**
   * A conta em uso do agy (v2): o segundo provedor tem a ativa dele, separada da do Claude (o campo `ativa` de
   * sempre). Estado de antes da v2 não tem estes campos: valem null/0, e a do Claude segue em `ativa`/`versao`/
   * `trocadaEm`/`proxima`, sem migração. Só o Trocador do agy lê e grava daqui (pelos acessores dele).
   */
  ativaAgy?: string | null;
  proximaAgy?: string | null;
  versaoAgy?: number;
  trocadaEmAgy?: number;
  /** O próximo rodízio do agy (o do Claude segue em `proximoRodizioEm`). */
  proximoRodizioAgyEm?: number | null;
  /** Linha do tempo de qual conta do agy estava em uso: [desde, id] (a do Claude segue em `linhaContas`). */
  linhaAgy?: [number, string][];
  /**
   * De quem é o login que está no arquivo ativo do agy, que não diz (0.33.6): a conta, a marca do login (o hash do token de
   * renovação) e o e-mail que o arquivo declarava quando se soube. `velho`: a conta já tem outro login na pasta dela.
   */
  principalAgy?: { conta: string; login: string; email: string | null; velho?: boolean } | null;
  /** De que conta é cada login já visto no agy: [marca] = id, ou "" (de ninguém daqui). Uma sessão aberta antes regrava o dela no arquivo. */
  loginsAgy?: Record<string, string>;
  /** A marca do login que está no arquivo ativo do agy sem se saber de que conta é, já avisado. */
  agySemDono?: string | null;
  contas: Record<string, ContaLocal>;
  eventos: Evento[];
  fila: ItemFila[];
  identidades: Record<string, Perfil>;
  config: ConfigLocal;
  proximoRodizioEm: number | null;
  historico: Record<string, PontoHistorico[]>;
  /** Linha do tempo de qual conta estava em uso: [desde, id]. É ela que diz de quem foi cada resposta. */
  linhaContas: [number, string][];
  nuvem: {
    computadorId: string | null;
    atribuicaoVersao: number;
    atribuicaoConta: string | null;
    /** A atribuição do agy vinda da nuvem (v3, 0057). Estado de antes não tem: vale null, e o ciclo do agy decide local. */
    atribuicaoContaAgy?: string | null;
  };
  /** O autoCompactWindow que o agente deixou no settings.json do Claude Code (null: nada dele lá). */
  resumoEscrito?: number | null;
  /** O "model" que o agente deixou no settings.json (null: nada dele lá). */
  modeloEscrito?: string | null;
  /** O "model" que a pessoa tinha antes do agente mexer (null: não tinha a chave). Volta quando a conta fica sem modelo. */
  modeloOriginal?: string | null;
  /** O modelo de cada conta da nuvem, pelo id dela (null: sem modelo). Conta fora daqui: a nuvem ainda não disse. */
  modelos?: Record<string, string | null>;
  /** Saída enxuta ligada neste computador (o painel liga; o mod lê pela ponte). */
  enxugar?: boolean;
  /** O DISABLE_AUTOUPDATER do `env` do settings.json é do agente (escolha "só pelo painel" do assistente). */
  assistenteDesligouAuto?: boolean;
  /** Quando o agente rodou o `claude update` sozinho pela última vez (epoch em segundos). */
  assistenteConferidoEm?: number;
  /** A última atualização do assistente de código feita pelo agente (a pedido do painel ou sozinho). */
  assistenteUltima?: UltimaAtualizacaoAssistente | null;
  /**
   * Conta que não roda o modelo das sessões deste computador (sem créditos de uso), pelo id local: fora da escolha
   * até `ate` (epoch em segundos). Sem nuvem é esta a marca; com nuvem, a da nuvem (contas_sem_modelo) decide.
   */
  semModelo?: Record<string, { modelo: string; ate: number }>;
  /** Sessões marcadas como críticas neste computador, pelo id da sessão: quando foram marcadas ou lembradas (epoch s). */
  sessoesCriticas?: Record<string, number>;
  /** Quando o agente rodou o treino de troca pela última vez (epoch em segundos; 0.24.0, treino.ts). */
  treinoEm?: number;
  /** O resultado do último treino de troca (só ok, aviso ou falha, com o texto; nada de login), que vai ao painel. */
  treinoUltimo?: { id: string; nome: string; situacao: "ok" | "aviso" | "falha"; detalhe: string; fazer?: string } | null;
  /** Quando o agente procurou segredo nos registros pela última vez (epoch em segundos; 0.34.7, registros.ts). */
  registrosEm?: number;
  /** O resultado da última busca (só quantos e de que tipo; nunca o valor), que vai ao painel. */
  registrosUltimo?: { id: string; nome: string; situacao: "ok" | "aviso" | "falha"; detalhe: string; fazer?: string } | null;
  /**
   * Contas que saíram de uso e ainda não voltaram ao cofre, pelo id local: quando entraram na lista (epoch s). A lista em
   * si vive na memória; isto a refaz depois de um reinício, para a cópia daqui não deixar de ser tentada (0.22.2).
   */
  saidasPendentes?: Record<string, number>;
  /**
   * As trilhas deste computador (0.18.0), pelo id da empresa na nuvem: as sessões de uma empresa separada rodam com o
   * login guardado na pasta da trilha, numa conta escolhida pela nuvem entre as da empresa.
   */
  trilhas?: Record<string, TrilhaLocal>;
  /** De que trilha é cada sessão, como o mod disse (pelo id da sessão): o contador põe as respostas dela na conta da trilha. */
  sessoesTrilha?: Record<string, { empresa: string; em: number }>;
  /** As últimas regras lidas da nuvem: depois de religar valem até ela responder, para a sessão não abrir em outra conta. */
  regrasEmpresas?: { empresas: EmpresaSeparada[]; regras: RegraEmpresa[] };
  /** O login da conta em uso cujo token de renovação está só com o agente (0.32.0, guardado.ts). Ausente: nenhum. */
  guardado?: LoginGuardado;
}

export interface TrilhaLocal {
  /** O id da empresa na nuvem. */
  empresa: string;
  nome: string;
  /** Onde fica o login da trilha (o CLAUDE_SECURESTORAGE_CONFIG_DIR das sessões dela). */
  pasta: string;
  /** A conta em uso na trilha (id local). */
  conta: string | null;
  /** Sobe a cada troca na trilha: o mod compara, como a `versao` da principal. */
  versao: number;
  /** A versão da atribuição da nuvem que está aplicada. */
  versaoNuvem: number;
  trocadaEm: number;
  /** Linha do tempo da conta da trilha: [desde, id]. */
  linha: [number, string][];
  /** Processos abertos pelo lançador nesta trilha (o pid continua o mesmo depois do exec). */
  pids: number[];
  /** Processos desta unidade abertos no login da principal, porque a conta dela estava lá: a principal não sai dela. */
  pidsPrincipal?: number[];
  /** A hora de início de cada um desses processos: depois de religar, número reaproveitado não prende a conta. */
  iniciosPrincipal?: Record<string, string>;
  /** As contas da unidade quando o processo abriu: ela pode deixar de ser a representante da trilha com ele vivo. */
  contasPrincipal?: string[];
  /** O último pedido do lançador (epoch em segundos). */
  pedidaEm: number;
}

export interface UltimaAtualizacaoAssistente {
  /** epoch em segundos */
  em: number;
  ok: boolean;
  de: string | null;
  para: string | null;
  sozinho: boolean;
  /** A versão que o painel pediu (0.12.0), quando pediu uma. */
  alvo?: string;
  erro?: string;
}

export const CONFIG_INICIAL: ConfigLocal = {
  auto: true,
  aviso: 90,
  troca: 95,
  modo: "limiar",
  rodizio: { minutos: 90, ordem: "aleatoria" },
  retomarHeadless: false,
  esperaEntreTrocasS: 90,
  intervaloS: 5,
  som: true,
  resumo: 180_000,
  criticas: false,
  criticasGatilho: 75,
  aproveitarVencer: false,
  aproveitarHoras: 48,
  prioridadeGatilho: 75,
};

export function estadoInicial(): EstadoLocal {
  return {
    formato: 1,
    ativa: null,
    proxima: null,
    versao: 0,
    trocadaEm: 0,
    contas: {},
    eventos: [],
    fila: [],
    identidades: {},
    config: clonar(CONFIG_INICIAL),
    proximoRodizioEm: null,
    historico: {},
    linhaContas: [],
    nuvem: { computadorId: null, atribuicaoVersao: 0, atribuicaoConta: null, atribuicaoContaAgy: null },
  };
}

export function carregarEstado(caminho: string): EstadoLocal {
  return comBase(lerJson<Partial<EstadoLocal>>(caminho));
}

function comBase(lido: Partial<EstadoLocal> | null): EstadoLocal {
  const base = estadoInicial();
  if (!lido || typeof lido !== "object" || Array.isArray(lido)) return base;
  return {
    ...base,
    ...lido,
    config: { ...base.config, ...(lido.config ?? {}) },
    nuvem: { ...base.nuvem, ...(lido.nuvem ?? {}) },
  };
}

/** A cópia boa do estado, ao lado dele: a do último estado lido inteiro, refeita quando a lista de contas muda. */
export function copiaBoaDo(caminho: string): string {
  return `${caminho}.bom`;
}

export interface Recuperacao {
  /** Onde ficou o arquivo ilegível (guardado como prova, nunca apagado). */
  estragado: string | null;
  /** De quando é a cópia boa que voltou (null: não havia cópia legível). */
  copiaDe: number | null;
}

/**
 * O estado na partida do agente. Ilegível (vazio ou com bytes nulos depois de uma queda de energia, relato de um usuário
 * de 22/10/2026), ele não vira um estado em branco calado: o arquivo estragado fica guardado ao lado e volta a cópia boa.
 * Sem cópia, começa em branco e as contas voltam pelas pastas. Só o agente chama isto (a linha de comando só lê).
 */
export function carregarEstadoDoAgente(caminho: string, agoraMs = Date.now()): { estado: EstadoLocal; recuperacao: Recuperacao | null } {
  if (!fs.existsSync(caminho)) return { estado: estadoInicial(), recuperacao: null };
  const lido = lerJson<Partial<EstadoLocal>>(caminho);
  if (lido && typeof lido === "object" && !Array.isArray(lido)) {
    const estado = comBase(lido);
    try {
      salvarCopiaBoa(caminho, estado);
    } catch {
      // sem a cópia nova, a de antes continua valendo
    }
    return { estado, recuperacao: null };
  }
  const carimbo = new Date(agoraMs).toISOString().replace(/[:.]/g, "-");
  let estragado: string | null = `${caminho}.estragado-${carimbo}`;
  try {
    fs.renameSync(caminho, estragado);
  } catch {
    estragado = null;
  }
  const bom = copiaBoaDo(caminho);
  const copia = lerJson<Partial<EstadoLocal>>(bom);
  if (copia && typeof copia === "object" && !Array.isArray(copia)) {
    let copiaDe = agoraMs;
    try {
      copiaDe = fs.statSync(bom).mtimeMs;
    } catch {
      // fica a hora de agora
    }
    return { estado: comBase(copia), recuperacao: { estragado, copiaDe } };
  }
  return { estado: estadoInicial(), recuperacao: { estragado, copiaDe: null } };
}

export function salvarCopiaBoa(caminho: string, estado: EstadoLocal): void {
  gravarJson(copiaBoaDo(caminho), estado);
}

export function salvarEstado(caminho: string, estado: EstadoLocal): void {
  gravarJson(caminho, estado);
}

/** O provedor de uma conta, com a leitura retrocompatível: sem o campo (estado de antes do agy), é o Claude. */
export function provedorDe(c: Pick<ContaLocal, "provedor"> | null | undefined): Provedor {
  return c?.provedor === "agy" ? "agy" : PROVEDOR_PADRAO;
}

export function novaConta(id: string, perfil: Perfil, pasta: string, agora: number, provedor: Provedor = PROVEDOR_PADRAO): ContaLocal {
  return {
    id,
    contaId: null,
    email: (perfil.email ?? "").toLowerCase(),
    org: perfil.org,
    accountUuid: perfil.accountUuid,
    orgUuid: perfil.orgUuid,
    plano: null,
    tier: perfil.tier,
    pasta,
    // só o agy grava o campo: a conta do Claude fica exatamente como sempre ficou no estado
    ...(provedor === "agy" ? { provedor } : {}),
    pausada: false,
    precisaLogin: false,
    conectadaEm: agora,
    janelas: [],
    lidoEm: null,
    fonte: null,
    tokenExpiraEm: null,
    erro: null,
    versaoCofre: null,
  };
}
