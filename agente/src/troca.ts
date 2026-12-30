// A troca de conta neste computador e tudo o que mexe na credencial local, com as regras do roteador que já roda:
//
// - trocar mexe só em `claudeAiOauth` e `organizationUuid`; o `mcpOAuth` é da máquina e fica na principal;
// - nunca renovar pela cópia guardada da conta ATIVA: as sessões renovam na principal e o token de renovação gira;
// - renovar e trocar a mesma conta nunca ao mesmo tempo (trava por conta); destino perto de vencer é renovado antes;
// - conferir a principal 5 s depois da troca e refazer se uma sessão regravou a conta antiga (até 3 vezes);
// - mudança feita por fora (um login à mão) é aceita, mas antes o último token visto da conta que saiu é guardado;
// - o `oauthAccount` do ~/.claude.json acompanha a troca, com a trava de diretório do assistente;
// - sem saber de quem é o token da principal, não troca (guardar na conta errada perderia o login certo);
// - a conta que está na trilha de uma empresa (0.18.0, trilhas.ts) é tratada como a em uso: o login vivo dela mora na
//   pasta da trilha, as sessões de lá renovam, e a principal não a pega.

import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { ROTULOS, janelaDaConta, type ApiContas, type Janela, type Perfil, type TipoJanela } from "./anthropic.js";
import type { Cli } from "./claudecli.js";
import type { ClaudeJson } from "./claudejson.js";
import {
  CONFERIR_TROCA_MS,
  HISTORICO_JANELA_S,
  HISTORICO_PASSO_S,
  IGNORAR_MEDIDA_APOS_TROCA_S,
  SAIU_HA_POUCO_S,
  LEITURA_VALIDA_S,
  LER_ESTACIONADA_S,
  RECUO_429_S,
  RENOVAR_ANTES_S,
  RENOVAR_PASSO_S,
  RITMO_JANELA_S,
  VENCIDO_EM_S,
  type Caminhos,
} from "./config.js";
import { maisNovo } from "./prazo-do-login.js";
import { loginRespondeu, tipoDaRecusa } from "./recusa.js";
import type { Resultado } from "./util/executor.js";
import {
  comLoginDe,
  emailDoTokenDe,
  expiraEmDe,
  hashRenovacaoDe,
  hashTokenDe,
  oauthDe,
  soLoginDe,
  temRenovacaoDe,
  PROVEDOR_PADRAO,
  type Blob,
  type Oauth,
  type Provedor,
  EntradaIlegivel,
} from "./credenciais/blob.js";
import { lerPasta, PRINCIPAL, type Credenciais } from "./credenciais/tipos.js";
import { estadoDaConta, gatilhoDeTroca, pctEfetivo, vistaDoProvedor } from "./decisao.js";
import { novaConta, provedorDe, type ContaLocal, type EstadoLocal, type ItemFila, type TipoEvento, type TrilhaLocal } from "./estado.js";
import type { Log } from "./util/log.js";
import type { Relogio } from "./util/tempo.js";
import type { LeituraDaNuvem } from "./uso-da-nuvem.js";
import { lerJson } from "./util/arquivos.js";
import { isoParaEpoch } from "./util/tempo.js";
import { Trava, Travas } from "./util/trava.js";

/** Login vencido, com renovação, recusado pela API e parado há tanto tempo: o assistente não consegue usá-lo. */
export const PRINCIPAL_MORTA_APOS_S = 15 * 60;
/** Leitura de uso com a cópia guardada mais nova que isto dispensa a conferência do login antes da troca. */
export const LOGIN_LIDO_HA_POUCO_S = 10 * 60;

/** O login da pasta que vence mais que isto depois do da cópia à parte foi emitido depois dele, e não é um arredondamento. */
const FOLGA_COPIA_S = 60;
/** Quantos logins já vistos em uso no agy ficam anotados (`loginsAgy`). */
const LOGINS_VISTOS = 200;
/** O erro da conta parada do agy cujo arquivo não abriu; sai quando ele abre. */
const NAO_SE_LEU = "o login guardado não se leu agora";

/** Um login guardado num arquivo de `copias/`, fora da pasta da conta. */
export interface CopiaAParte {
  arquivo: string;
  login: Blob;
}

export interface Ganchos {
  /** Pode renovar esta conta agora? (sem nuvem: sempre; com nuvem: só com a posse; modo sombra: nunca) */
  podeRenovar(id: string): boolean;
  /** Conta nova apareceu na principal ou numa pasta (para registrar na nuvem). */
  aoConectar?(id: string): void;
  aoEvento?(tipo: TipoEvento, texto: string, dados: Record<string, unknown>): void;
  /** O login desta conta mudou aqui: as sessões renovaram o da principal, ou o agente renovou o guardado. */
  aoRenovar?(id: string): void;
  /** Alguém trocou a conta em uso por fora do agente: esta é a que saiu, com o último login dela já na pasta. */
  aoMudarPorFora?(anterior: string): void;
  /** Agora o arquivo ativo não é de conta nenhuma (um login do agy aberto pelo painel): nada o lê nem o troca (0.33.6). */
  ocupado?(): boolean;
  /** Uma conta que o Reveza ainda não conhece, em que a pessoa entrou à mão no agy, pode entrar neste computador? (0.33.6) */
  podeEntrar?(email: string): boolean;
}

/**
 * `false`: o assistente disse que o login não vale mais (pede /login, token revogado). `"momentaneo"`: não renovou, mas
 * sem o assistente dizer isso (rede, serviço fora, limite): a conta não é marcada na hora (relato do Paulo, 22/10/2026:
 * o MacBook marcou "precisa entrar de novo" numa conta que funcionava pelo cofre, depois de uma renovação que tropeçou).
 * `"vivo"`: não renovou, mas o assistente acabou de usar o login (0.31.0): a conta não pede login.
 */
export type ResultadoRenovar = true | false | "bloqueado" | "momentaneo" | "vivo";
/** Roda junto com o assistente que renova, até `acabou`: verdadeiro assim que o login novo está na pasta. */
export type Olhar = (acabou: () => boolean) => Promise<boolean>;
/** `resto`: o assistente que ainda roda depois de o login novo nascer (nunca falha; acaba quando ele sai). */
interface Acompanha {
  olhar: Olhar;
  resto?: Promise<void>;
}
/** O pedido de um login que acabou e não se conferiu na hora, anotado na pasta dele (0.33.3, logins.ts). */
export const LOGIN_A_CONFERIR = ".login-a-conferir";

/** O que o assistente diz quando o login morreu de fato. */
export const LOGIN_MORTO = /\/login\b|invalid_grant|revoked|not logged in|"loggedIn"\s*:\s*false|invalid authentication|authentication_error|session expired and could not be refreshed/i;
/** A troca não pôs a conta: o login dela venceu e o assistente disse que ele morreu (a conta fica pedindo login). */
export const ERRO_LOGIN_MORTO = "o login venceu e não renova mais";
/** A conta em uso não voltou ao assistente: o login dela venceu, é o mesmo que já estava lá e não renovou agora. */
export const ERRO_LOGIN_VENCIDO = "o login desta conta venceu e não renovou agora; tento de novo em 10 minutos (depois de 3 horas assim, ela passa a pedir login)";
/** Depois de uma renovação que tropeçou, a próxima tentativa. */
export const RECUO_RENOVAR_S = 1800;
/** A leitura de uso que passa disto não vale por cima de outra que terminou no meio (0.33.1). */
const LEITURA_LONGA_S = 120;
/** Quanto a mudança da conta em uso por fora espera a pasta da conta de antes responder (0.33.1). */
export const PASTA_MUDA_S = 180;
/** Tropeçando sem parar por este tempo, a conta passa a pedir login. */
export const PEDIR_LOGIN_APOS_S = 3 * 3600;

/** Quanto tempo a conta fica fora da escolha deste computador depois de não rodar o modelo de uma sessão. */
export const SEM_MODELO_S = 6 * 3600;
/**
 * Sessão que bateu o limite numa conta deste computador que já saiu de uso: quanto o mod espera antes de mandá-la
 * continuar (a sessão relê o login a cada 30 s), na primeira e na segunda vez. Na terceira, ela não está pegando a troca.
 */
export const ATRASADA_ESPERA_S = [35, 120] as const;
/** As vezes que uma sessão atrasada na mesma conta pode ter voltado, nesta mesma versão da troca, valem por isto. */
export const ATRASADA_VALE_S = 3600;
/**
 * Onde o assistente roda com login próprio, que o Reveza não troca (o app de desktop, pelo `CLAUDE_CODE_ENTRYPOINT` que o
 * mod manda): numa conta deste computador ele não está atrasado na troca, está noutra conta, e esperar não adianta. É o
 * mesmo conjunto que o assistente 2.1.312 trata como app de desktop (o Cowork é o `local-agent`).
 */
const LOGIN_PROPRIO = new Set(["claude-desktop", "claude-desktop-3p", "local-agent"]);

/** A rotina que o mod manda (REVEZA_ROTINA da sessão), só com a forma de um nome; null sem ela. */
export function rotinaValida(v: unknown): string | null {
  return typeof v === "string" && /^[\w.:@-]{1,80}$/.test(v) ? v : null;
}

/**
 * Quando a conta cheia volta a ter crédito: o reset mais tardio entre as janelas cheias (100% ou mais). Null quando
 * nenhuma está cheia ou quando uma cheia não diz quando renova (aí só a troca de conta faz a sessão voltar).
 */
export function voltaDaConta(c: ContaLocal): number | null {
  let volta: number | null = null;
  for (const j of c.janelas ?? []) {
    if (!janelaDaConta(j.tipo) || j.pct === null || j.pct === undefined || Number(j.pct) < 100) continue;
    if (!j.resetEm) return null;
    volta = Math.max(volta ?? 0, j.resetEm);
  }
  return volta;
}

export type SituacaoDaSessao = "ativa" | "atrasada" | "outra" | "desconhecida";
export type RespostaDoLimite = {
  ok: true;
  trocou: boolean;
  versao: number;
  anotado: boolean;
  outraConta?: true;
  /** Segundos que o mod espera antes de mandar a sessão continuar (sessão atrasada na troca). */
  aguardarS?: number;
  /** A sessão voltou e bateu de novo na mesma conta: o e-mail dela, para o mod dizer que a sessão não pegou a troca. */
  naoPegou?: string;
};

export class Trocador {
  readonly geral = new Trava();
  private travasConta = new Travas();
  /** [conta, blob] da última leitura da principal: o token mais novo da conta em uso. */
  ultimaPrincipal: [string, Blob] | null = null;
  recuo: Record<string, number> = {};
  ultimaLeitura: Record<string, number> = {};
  /**
   * A leitura de uso que a nuvem tem de uma conta (0.25.1, uso-da-nuvem.ts), pelo id na nuvem. Só a visão pública a usa,
   * para a conta que está com outro computador; nada da decisão nem do estado gravado passa por ela.
   */
  deFora: ((contaId: string | null) => LeituraDaNuvem | null) | null = null;
  /** Desde quando a renovação de cada conta tropeça sem o assistente dizer que o login morreu (epoch em segundos). */
  tropecoDesde: Record<string, number> = {};
  /** O login (hash) da conta em uso que já voltou ao assistente vencido e sem renovar: o mesmo não volta de novo. */
  private repostoVencido: Record<string, string> = {};
  /** O motivo da última renovação que não pegou e o status da última leitura recusada, já no registro (por conta). */
  private recusaAnotada: Record<string, string> = {};
  private leituraAnotada: Record<string, number> = {};
  /** Pastas de conta sem login e fora da lista, já avisadas nesta partida do agente. */
  private pastasSemLogin = new Set<string>();
  /** Sessões atrasadas na troca que já foram mandadas continuar: em que conta estavam, em que versão e quantas vezes. */
  private atrasadas = new Map<string, { conta: string; versao: number; vezes: number; em: number }>();
  sombra = false;
  private ultimoFaria = "";
  /** A principal já foi lida desde que o agente subiu? */
  principalLida = false;
  /** Desde quando a principal está sem login de conta (null: com login, ou ainda não lida). */
  principalSemLoginDesde: number | null = null;
  /**
   * O login da conta em uso venceu e as sessões não conseguem renovar (a API recusa e ninguém o renovou em 15 min),
   * com o hash dele: para o agente, é o mesmo que o assistente sem login, e a busca repõe a conta (0.16.4).
   */
  principalMorta: { desde: number; hash: string } | null = null;

  /** Anota o que a leitura da principal mostrou: com login, ou desde quando está sem. */
  private anotarPrincipal(blob: Blob | null): void {
    this.principalLida = true;
    const h = this.hashP(blob);
    if (h) this.principalSemLoginDesde = null;
    else this.principalSemLoginDesde ??= this.agora();
    if (this.principalMorta && this.principalMorta.hash !== h) this.principalMorta = null;
  }

  constructor(
    public estado: EstadoLocal,
    private cred: Credenciais,
    private api: ApiContas,
    private cli: Cli,
    private cj: ClaudeJson,
    private c: Caminhos,
    private relogio: Relogio,
    private log: Log,
    private ganchos: Ganchos,
    private salvar: () => void,
    /**
     * O provedor deste trocador: qual assistente ele troca. O de sempre é o Claude; o do agy é um segundo
     * Trocador, com as credenciais, a API e a CLI dele (agy.ts, apy-agy.ts) e o mesmo motor daqui.
     */
    readonly provedor: Provedor = PROVEDOR_PADRAO,
  ) {}

  // O login na forma do provedor deste trocador: no Claude, `claudeAiOauth`/`organizationUuid`; no agy, o
  // `token`/`auth_method` do arquivo dele. Todo o resto da classe fala por estes atalhos, nunca direto no blob.
  private soLoginP(blob: Blob | null | undefined): Blob {
    return soLoginDe(blob, this.provedor);
  }
  private comLoginP(base: Blob | null | undefined, login: Blob): Blob {
    return comLoginDe(base, login, this.provedor);
  }
  private oauthP(blob: Blob | null | undefined): Oauth {
    return oauthDe(blob, this.provedor);
  }
  private hashP(blob: Blob | null | undefined): string | null {
    return hashTokenDe(blob, this.provedor);
  }
  /** O que não muda enquanto o login é o mesmo: o token de renovação (no agy ele não gira), ou o de acesso sem ele. */
  private marcaP(blob: Blob | null | undefined): string | null {
    return hashRenovacaoDe(blob, this.provedor) ?? this.hashP(blob);
  }
  private expiraP(blob: Blob | null | undefined): number {
    return expiraEmDe(blob, this.provedor);
  }
  private temRenovP(blob: Blob | null | undefined): boolean {
    return temRenovacaoDe(blob, this.provedor);
  }
  /**
   * O login que estava na principal, para a pasta da conta dele. Um só com o acesso (o que as sessões têm com o login
   * guardado, 0.32.0) não apaga o token de renovação de lá.
   */
  private paraPasta(guardada: Blob | null, vinda: Blob | null): Blob {
    const soAcesso = this.provedor === "claude" && !this.temRenovP(vinda) && this.temRenovP(guardada);
    return this.comLoginP(guardada, this.soLoginP(soAcesso ? guardada : vinda));
  }

  /**
   * O que está na pasta em que `vinda` vai entrar. Um login só com o acesso precisa do token de renovação de lá: sem saber o
   * que há nela, não entra (erro). O inteiro entra de qualquer jeito.
   */
  private lerParaPor(pasta: string, vinda: Blob | null): Promise<Blob | null> {
    return this.temRenovP(vinda) ? this.cred.ler(pasta) : lerPasta(this.cred, pasta);
  }

  /** A pasta-mãe das contas deste provedor: as do Claude em `contas`, as do agy em `contas-agy` (separadas). */
  private pastaBase(): string {
    return this.provedor === "agy" ? this.c.contasAgy : this.c.contas;
  }

  // A conta em uso DESTE provedor (v2): a do Claude é o `ativa` de sempre do estado; a do agy tem o campo dela
  // (`ativaAgy`), para os dois Trocadores dividirem o mesmo estado sem um pisar na ativa do outro. O mesmo vale
  // para a versão (o mod compara a do Claude para saber que a conta mudou), a hora da última troca (a espera
  // entre trocas é por provedor) e a próxima anunciada. Todo o resto da classe fala por estes acessores.
  get ativaAtual(): string | null {
    return this.provedor === "agy" ? (this.estado.ativaAgy ?? null) : this.estado.ativa;
  }
  set ativaAtual(v: string | null) {
    if (this.provedor === "agy") this.estado.ativaAgy = v;
    else this.estado.ativa = v;
  }
  get versaoAtual(): number {
    return this.provedor === "agy" ? (this.estado.versaoAgy ?? 0) : this.estado.versao;
  }
  set versaoAtual(v: number) {
    if (this.provedor === "agy") this.estado.versaoAgy = v;
    else this.estado.versao = v;
  }
  get trocadaEmAtual(): number {
    return this.provedor === "agy" ? (this.estado.trocadaEmAgy ?? 0) : this.estado.trocadaEm;
  }
  set trocadaEmAtual(v: number) {
    if (this.provedor === "agy") this.estado.trocadaEmAgy = v;
    else this.estado.trocadaEm = v;
  }
  get proximaAtual(): string | null {
    return this.provedor === "agy" ? (this.estado.proximaAgy ?? null) : this.estado.proxima;
  }
  set proximaAtual(v: string | null) {
    if (this.provedor === "agy") this.estado.proximaAgy = v;
    else this.estado.proxima = v;
  }

  // ------------------------------------------------------------------------------------------------ apoio

  agora(): number {
    return this.relogio.agora();
  }

  evento(tipo: TipoEvento, texto: string, dados: Record<string, unknown> = {}): void {
    this.estado.eventos.unshift({ em: this.agora(), tipo, texto, dados });
    this.estado.eventos.splice(100);
    (tipo === "erro" ? this.log.erro : this.log.info).call(this.log, `[${tipo}] ${texto}`);
    this.ganchos.aoEvento?.(tipo, texto, dados);
  }

  /**
   * Conta removida pelo painel (0.12.0, `contas_removidas` da nuvem): sai da lista deste computador e o login guardado
   * dela é apagado, junto com a pasta da conta (sem isso, a recuperação da partida a traria de volta pelo `.claude.json`
   * da pasta). Nunca a conta em uso: a nuvem passa o computador para outra antes de remover, e ela espera essa troca.
   */
  async esquecer(id: string): Promise<boolean> {
    return this.geral.com(() =>
      this.travaConta(id).com(async () => {
        const c = this.estado.contas[id];
        if (!c || id === this.ativaAtual || this.trilhaDe(id)) return false;
        await this.cred.apagar(c.pasta).catch((e: Error) => this.log.erro(`apagar o login de ${c.email}: ${e.message}`));
        // só a pasta da própria conta, direto dentro de ~/.reveza/contas
        const dentro = path.relative(this.pastaBase(), c.pasta);
        if (dentro && dentro !== ".." && !dentro.startsWith(`..${path.sep}`) && !path.isAbsolute(dentro) && !dentro.includes(path.sep)) {
          fs.rmSync(c.pasta, { recursive: true, force: true });
        }
        delete this.estado.contas[id];
        delete this.estado.historico[id];
        if (this.estado.semModelo) delete this.estado.semModelo[id];
        delete this.recuo[id];
        delete this.ultimaLeitura[id];
        delete this.tropecoDesde[id];
        delete this.repostoVencido[id];
        delete this.recusaAnotada[id];
        delete this.leituraAnotada[id];
        if (this.proximaAtual === id) this.proximaAtual = null;
        this.evento("info", `A conta ${c.email} saiu do Reveza pelo painel; o login dela guardado neste computador foi apagado.`, { conta: id });
        this.salvar();
        return true;
      }),
    );
  }

  travaConta(id: string): Trava {
    return this.travasConta.de(id);
  }

  /** A trilha (empresa separada, 0.18.0) em que a conta está agora neste computador, ou null. */
  trilhaDe(id: string): TrilhaLocal | null {
    for (const t of Object.values(this.estado.trilhas ?? {})) if (t.conta === id) return t;
    return null;
  }

  /** Onde mora o login vivo da conta: a principal (em uso), a pasta da trilha em que ela está, ou a pasta dela. */
  entradaDe(id: string): string {
    if (id === this.ativaAtual) return PRINCIPAL;
    const t = this.trilhaDe(id);
    return t ? t.pasta : (this.estado.contas[id]?.pasta ?? "");
  }

  async identidade(blob: Blob | null): Promise<Perfil | null> {
    const h = this.hashP(blob);
    if (!h) return null;
    const cache = this.estado.identidades;
    if (!cache[h]) {
      const { perfil } = await this.api.perfil(this.oauthP(blob).accessToken!);
      if (!perfil) return null;
      // o agy responde pelo login que está no arquivo ativo: se ele mudou no meio, a resposta não é deste (0.33.6)
      if (this.provedor === "agy" && this.marcaP(await this.cred.ler(PRINCIPAL)) !== this.marcaP(blob)) return null;
      cache[h] = perfil;
      const chaves = Object.keys(cache);
      for (const k of chaves.slice(0, Math.max(0, chaves.length - 50))) delete cache[k];
    }
    return cache[h]!;
  }

  /**
   * O login que está na principal é mesmo desta conta? Quem entra em outra conta à mão troca o login sem o agente ver, e
   * até a conferência seguinte ele ainda consta como o da conta de antes: mandá-lo assim ao cofre poria o login de uma
   * conta no nome de outra. Sem prova guardada e sem resposta da Anthropic, não. No agy, a prova é a de `donoDoLogin`.
   */
  async principalEhDe(id: string, blob: Blob | null): Promise<boolean> {
    const h = this.hashP(blob);
    if (!h) return false;
    if (this.ultimaPrincipal?.[0] === id && this.hashP(this.ultimaPrincipal[1]) === h) return true;
    const dono = this.provedor === "agy" ? await this.donoDoLogin(blob!) : null;
    if (dono) return dono.id === id && !dono.velho;
    const perfil = await this.identidade(blob).catch(() => null);
    return !!perfil && this.contaDoPerfil(perfil) === id;
  }

  /**
   * O login de uma trilha é de outra conta, que o Reveza conheça ou não? Só uma identidade respondida diz que sim: o
   * perfil não responde com o token vencido, e o token de renovação dele ainda é o mais novo da conta.
   */
  async loginDeOutraConta(id: string, blob: Blob | null): Promise<boolean> {
    const perfil = await this.identidade(blob).catch(() => null);
    if (!perfil) return false;
    const quem = this.contaDoPerfil(perfil);
    if (quem !== null) return quem !== id;
    const c = this.estado.contas[id];
    if (c?.accountUuid && perfil.accountUuid) return true;
    return !!perfil.email && perfil.email.toLowerCase() !== c?.email; // conta daqui sem código guardado: vale o e-mail
  }

  contaDoPerfil(perfil: Perfil): string | null {
    // no agy não há uuid de conta/organização: a identidade é o e-mail que o /usage devolve
    if (this.provedor === "agy") {
      if (!perfil.email) return null;
      const e = perfil.email.toLowerCase();
      // 0.25.0: o mesmo e-mail pode ter conta do Claude; o login do agy não pode cair nela
      for (const [id, c] of Object.entries(this.estado.contas)) if (c.email === e && provedorDe(c) === "agy") return id;
      return null;
    }
    for (const [id, c] of Object.entries(this.estado.contas)) {
      // 0.25.0: a do agy não tem código de conta (null); um perfil do Claude sem ele casaria com ela
      if (provedorDe(c) === "claude" && c.accountUuid === perfil.accountUuid && c.orgUuid === perfil.orgUuid) return id;
    }
    return null;
  }

  /** Quem é a conta de uma pasta, pelo `oauthAccount` do .claude.json dela (sem rede e sem token). */
  perfilDaPasta(pasta: string): Perfil | null {
    if (this.provedor === "agy") return null; // o agy não grava .claude.json: a identidade dele vem da API (ApiAgy)
    const o = lerJson<{ oauthAccount?: Record<string, unknown> }>(path.join(pasta, ".claude.json"))?.oauthAccount;
    const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
    if (!o || !texto(o.accountUuid) || !texto(o.organizationUuid)) return null;
    return {
      accountUuid: texto(o.accountUuid),
      email: texto(o.emailAddress)?.toLowerCase() ?? null,
      orgUuid: texto(o.organizationUuid),
      org: texto(o.organizationName),
      orgTipo: texto(o.organizationType),
      tier: texto(o.organizationRateLimitTier),
    };
  }

  /**
   * De quem é o login do arquivo ativo do agy (0.33.6)? As versões 1.5 não dizem. Vale, nesta ordem: o que se sabia dele; os
   * logins já vistos e os guardados (`loginsVistos`); o e-mail que o `/usage` disse; o que o arquivo declara. O declarado pode
   * ser de outra conta: até a 0.33.5 a troca não o mudava, e uma sessão aberta antes regrava o login dela sem mexer no resto.
   * Então ele só vale num login nunca visto aqui, e se é o da conta em uso ou mudou desde que se soube de quem era o do arquivo.
   * Null: não se sabe. `id` null: uma conta que o Reveza não conhece. `velho`: uma sessão antiga o regravou, e ele não vale: a
   * conta já tem outro na pasta (ou ela não se leu agora), ou, com `id` null, ele não é de nenhuma que esteja aqui.
   */
  private async donoDoLogin(blob: Blob): Promise<{ id: string | null; email: string; velho: boolean } | null> {
    const contas = this.estado.contas;
    const visto = this.estado.principalAgy;
    const marca = this.marcaP(blob)!;
    if (visto && !visto.velho && visto.login === marca && contas[visto.conta]) return { id: visto.conta, email: contas[visto.conta]!.email, velho: false };
    const era = (await this.loginsVistos())[marca];
    if (era !== undefined) {
      if (!contas[era]) return { id: null, email: "", velho: true };
      const la = await lerPasta(this.cred, contas[era]!.pasta).then((b) => this.marcaP(b), () => undefined);
      return { id: era, email: contas[era]!.email, velho: la !== null && la !== marca };
    }
    const declarado = emailDoTokenDe(blob, "agy");
    const vale = declarado === contas[this.ativaAtual ?? ""]?.email || (!!visto && visto.email !== declarado);
    const email = this.estado.identidades[this.hashP(blob) ?? ""]?.email?.toLowerCase() ?? (vale ? declarado : null);
    if (!email) return null;
    const id = this.contaPorEmail(email);
    // uma conta daqui sem nome (chegou do cofre até a 0.33.5) pode ser esta: entrar como nova a poria duas vezes
    if (!id && Object.values(contas).some((c) => provedorDe(c) === "agy" && !c.email)) return null;
    return { id, email, velho: false };
  }

  /** `loginsAgy`, com os logins guardados agora nas pastas: qualquer um pode ter estado em uso antes da 0.33.6. */
  private async loginsVistos(): Promise<Record<string, string>> {
    const r: Record<string, string> = {};
    for (const [id, c] of Object.entries(this.estado.contas)) {
      const marca = provedorDe(c) === "agy" ? this.marcaP(await lerPasta(this.cred, c.pasta).catch(() => null)) : null;
      if (marca) r[marca] = id;
    }
    const vistos = (this.estado.loginsAgy ??= {});
    for (const [marca, id] of Object.entries(r)) if (!this.estado.contas[vistos[marca] ?? ""]) vistos[marca] = id;
    return vistos;
  }

  /** Anota de quem é o login que está no arquivo ativo do agy. */
  private anotarDono(conta: string, blob: Blob, velho = false): void {
    if (this.provedor !== "agy") return;
    const login = this.marcaP(blob)!;
    this.estado.principalAgy = { conta, login, email: emailDoTokenDe(blob, "agy"), ...(velho ? { velho } : {}) };
    this.estado.agySemDono = null;
    const vistos = (this.estado.loginsAgy ??= {});
    delete vistos[login]; // o mais novo vai para o fim: quem sai, no limite, é o mais antigo
    vistos[login] = conta;
    for (const m of Object.keys(vistos).slice(0, -LOGINS_VISTOS)) delete vistos[m];
  }

  /**
   * O arquivo ativo com o login desta conta. No agy, o e-mail declarado vai junto: senão seguia lá o da conta de antes. E o login
   * que sai sem se saber de quem é fica anotado como de ninguém: se voltar, foi uma sessão que ficou aberta (0.33.6).
   */
  private async paraPrincipal(base: Blob | null, login: Blob | null, id: string): Promise<Blob> {
    const novo = this.comLoginP(base, this.soLoginP(login));
    if (this.provedor !== "agy") return novo;
    const sai = this.marcaP(base);
    const vistos = await this.loginsVistos();
    if (sai) vistos[sai] ??= "";
    delete novo.id_token_email;
    const email = this.estado.contas[id]?.email;
    return email ? { ...novo, id_token_email: email } : novo;
  }

  /**
   * O login do arquivo ativo do agy, que é desta conta, vai para a pasta dela. Fica o que vence depois: o de lá pode ser um
   * login feito de novo, que ainda não passou a valer. Erro: a pasta não se leu, ou não gravou.
   */
  private async guardarNaPasta(id: string, blob: Blob): Promise<void> {
    const pasta = this.estado.contas[id]!.pasta;
    const la = await lerPasta(this.cred, pasta);
    if (this.marcaP(la) !== this.marcaP(blob) && this.expiraP(la) > this.expiraP(blob)) return;
    await this.cred.gravar(pasta, this.comLoginP(la, this.soLoginP(blob)));
  }

  /** Há no agy um login que não se sabe de quem é, ou de uma conta que não pode entrar aqui: ele não vai para a de ninguém. */
  private async semDono(blob: Blob, email: string | null, avisar: boolean): Promise<string | null | undefined> {
    const ativa = this.ativaAtual;
    if (!(await this.guardarUltimaPrincipal(ativa, null))) return undefined;
    this.pastaMuda = null;
    this.ultimaPrincipal = null;
    const marca = this.marcaP(blob);
    if (marca && this.estado.agySemDono !== marca) {
      this.estado.agySemDono = marca;
      const oque = email
        ? `Alguém entrou à mão no agy em ${email}, que não está na lista de contas deste computador (contas-permitidas.txt).`
        : "Alguém entrou à mão no agy, e o Reveza não sabe de que conta é esse login.";
      if (avisar) this.evento("aviso", `${oque} Ele não entra no lugar do login de nenhuma, e fica numa cópia à parte quando outra conta entrar.`);
    }
    return ativa;
  }

  /**
   * O login sem dono, numa cópia à parte. A que já está em `copias/` serve: a troca que recomeça, o agente que religou e duas
   * sessões que se alternam não fazem outra a cada vez (0.33.8). A que não se lê, ou que a pessoa apagou, não conta.
   */
  private copiarSemDono(atual: Blob): boolean {
    const marca = this.marcaP(atual);
    const pasta = path.join(this.c.base, "copias");
    let nomes: string[] = [];
    try {
      nomes = fs.readdirSync(pasta);
    } catch {
      // nenhuma cópia ainda, ou a pasta não se lista
    }
    return nomes.some((n) => this.marcaP(lerJson<Blob>(path.join(pasta, n))) === marca) || !!this.guardarCopiaDaPrincipal(atual);
  }

  /**
   * O login do arquivo ativo do agy, antes de outro entrar no lugar: vai para a pasta da conta dele, ou para uma cópia à parte
   * se não se sabe de quem é. Um texto: não dá para trocar agora, e por quê.
   */
  private async guardarAntesDeTrocar(atual: Blob | null): Promise<string | null> {
    const marca = this.marcaP(atual);
    if (!marca) return null;
    const visto = this.estado.principalAgy;
    let dono = visto?.login === marca && this.estado.contas[visto.conta] ? visto.conta : null;
    // a pessoa entrou em outra conta depois da conferência: a próxima vez vê de quem é
    if (!dono && this.estado.agySemDono !== marca) return "o login do agy mudou no meio da troca";
    if (dono && visto!.velho) return null; // a pasta da conta tem um mais novo
    if (dono) {
      try {
        await this.guardarNaPasta(dono, atual!);
      } catch (e) {
        this.log.erro(`o login de ${this.estado.contas[dono]!.email} não foi para a pasta dela (${(e as Error).message}): guardo uma cópia`);
        dono = null;
      }
    }
    return dono || this.copiarSemDono(atual!) ? null : "não consegui guardar uma cópia do login que está no agy";
  }

  /** O login novo que não entrou em uso, já no registro: uma linha por login, e não por tentativa. */
  private naoValeu: string | null = null;

  /**
   * O login guardado na pasta da conta em uso do agy passa a valer (0.33.6; antes, quem entrava de novo na conta em uso seguia
   * com o login velho, e a troca seguinte o gravava por cima do novo). `agora`: ele acabou de ser feito, e vale também no lugar
   * de um login que não se sabe de quem é. `esperou`: foi feito antes, e a pessoa pode ter mexido no agy depois; no lugar de
   * nenhum login ele vale. `ciclo`: só se vence depois do que está em uso, ou se uma sessão antiga regravou o arquivo. Chamar com `geral`.
   */
  async valerDaPasta(id: string, quando: "agora" | "esperou" | "ciclo"): Promise<void> {
    const c = this.estado.contas[id];
    if (this.provedor !== "agy" || !c || id !== this.ativaAtual || this.sombra || this.ganchos.ocupado?.()) return;
    const novo = await lerPasta(this.cred, c.pasta).catch(() => null);
    const atual = await lerPasta(this.cred, PRINCIPAL).catch(() => undefined);
    if (atual === undefined) return; // um dos dois não se leu: a próxima vez vê
    const marca = this.marcaP(novo);
    const sai = this.marcaP(atual);
    if (!this.temRenovP(novo) || marca === sai) return;
    const dono = sai ? await this.donoDoLogin(atual!) : null;
    if (dono?.id ? dono.id !== id : dono && !dono.velho && (this.ganchos.podeEntrar?.(dono.email) ?? true)) return; // a pessoa está em outra conta: a conferência cuida dela
    const regravado = quando === "ciclo" && !!dono?.velho;
    if (quando === "ciclo" && !regravado && (!dono?.id || this.expiraP(novo) <= this.expiraP(atual))) return;
    if (quando === "esperou" && sai && !dono?.id) return;
    try {
      if (sai && !dono?.id && !this.copiarSemDono(atual!)) throw new Error("não guardei uma cópia do que está lá");
      const nova = await this.paraPrincipal(atual, novo!, id);
      await this.cred.gravar(PRINCIPAL, nova);
      this.ultimaPrincipal = [id, nova];
      this.anotarPrincipal(nova);
      this.anotarDono(id, nova);
    } catch (e) {
      if (this.naoValeu !== marca) this.log.erro(`o login novo de ${c.email} no agy ainda não entrou em uso: ${(e as Error).message}; tento de novo a cada minuto`);
      this.naoValeu = marca;
      return;
    }
    this.ganchos.aoRenovar?.(id);
    if (regravado) return this.log.info(`uma sessão antiga do agy regravou o login dela: pus de volta o que vale, de ${c.email}`);
    this.evento("info", `O login novo de ${c.email} já vale no agy deste computador.`, { conta: id });
  }

  /**
   * A conta daqui de um login que veio como `email`: a que tem esse e-mail ou, sem nenhuma, a que o painel pediu e está aqui sem
   * nome (chegou do cofre até a 0.33.5), se ele é o do pedido. Sem isso, o login entraria como o de uma conta nova (0.33.8).
   */
  contaDoLogin(email: string, pedido: { email: string; contaId: string | null } | null): string | null {
    const id = this.contaPorEmail(email);
    if (id || !pedido?.contaId || pedido.email !== email) return id;
    return Object.values(this.estado.contas).find((c) => !c.email && c.contaId === pedido.contaId && provedorDe(c) === this.provedor)?.id ?? null;
  }

  contaPorEmail(email: string): string | null {
    const e = email.trim().toLowerCase();
    // 0.25.0: o mesmo e-mail pode ter conta nos dois assistentes; cada Trocador acha a sua
    return Object.values(this.estado.contas).find((c) => c.email === e && provedorDe(c) === this.provedor)?.id ?? null;
  }

  novoId(): string {
    let id = randomBytes(4).toString("hex");
    while (this.estado.contas[id]) id = randomBytes(4).toString("hex");
    return id;
  }

  novaPasta(id = this.novoId()): string {
    const pasta = path.join(this.pastaBase(), id);
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    return pasta;
  }

  registrar(perfil: Perfil, pasta: string, blob: Blob | null, id = path.basename(pasta)): string {
    const conta = novaConta(id, perfil, pasta, this.agora(), this.provedor);
    const o = this.oauthP(blob);
    conta.plano = typeof o.subscriptionType === "string" ? o.subscriptionType : null;
    conta.tier = (typeof o.rateLimitTier === "string" ? o.rateLimitTier : null) ?? perfil.tier;
    this.estado.contas[id] = conta;
    return id;
  }

  marcarLinha(id: string, t: number): void {
    // a linha do tempo é por provedor: a do agy não entra na do Claude (é ela que atribui as respostas às contas)
    const linha = this.provedor === "agy" ? (this.estado.linhaAgy ??= []) : this.estado.linhaContas;
    if (!linha.length || linha[linha.length - 1]![1] !== id) {
      linha.push([t, id]);
      linha.splice(0, Math.max(0, linha.length - 2000));
    }
  }

  /** A conta em uso num instante: a da principal, ou a da trilha da sessão (0.18.0) quando ela é de uma. */
  contaEm(ts: number, sessao?: string): string | null {
    const empresa = sessao ? this.estado.sessoesTrilha?.[sessao]?.empresa : undefined;
    const t = empresa ? this.estado.trilhas?.[empresa] : undefined;
    if (t) {
      let daTrilha: string | null = null;
      for (const [desde, id] of t.linha) {
        if (desde > ts) break;
        daTrilha = id || null;
      }
      return daTrilha;
    }
    let conta: string | null = null;
    for (const [desde, id] of this.estado.linhaContas) {
      if (desde > ts) break;
      conta = id;
    }
    return conta;
  }

  private claudeJsonDa(conta: ContaLocal): string {
    return path.join(conta.pasta, ".claude.json");
  }

  /**
   * O `oauthAccount` do ~/.claude.json vai para a pasta da conta só quando é dela: com trilhas, uma sessão de outra
   * empresa pode ter regravado ali a conta dela (o assistente relê o perfil a cada 24 h), e a pasta ficaria dizendo que
   * a conta é outra. Só um dado conhecido e diferente (conta, organização ou e-mail) diz que não é dela.
   */
  private async copiarParaConta(conta: ContaLocal): Promise<void> {
    if (this.provedor === "agy") return; // sem .claude.json no agy: não há oauthAccount para acompanhar a troca
    const o = this.cj.lerConta(this.c.claudeJson);
    if (!o) return;
    const difere = (lido: unknown, nosso: string | null | undefined) =>
      typeof lido === "string" && !!lido && !!nosso && lido.toLowerCase() !== nosso.toLowerCase();
    if (difere(o.accountUuid, conta.accountUuid) || difere(o.organizationUuid, conta.orgUuid) || difere(o.emailAddress, conta.email)) {
      this.log.info(`o oauthAccount do .claude.json não é de ${conta.email}; não copio para a pasta dela`);
      return;
    }
    await this.copiarConta(this.c.claudeJson, this.claudeJsonDa(conta));
  }

  private async copiarConta(de: string, para: string): Promise<void> {
    if (this.provedor === "agy") return; // idem copiarParaConta
    try {
      await this.cj.copiar(de, para);
    } catch (e) {
      this.log.erro(`oauthAccount não copiado de ${de} para ${para}: ${(e as Error).message}`);
    }
  }

  // ------------------------------------------------------------------------------------------------ principal

  conferirPrincipal(): Promise<string | null> {
    return this.geral.com(() => this.conferirPrincipalDentro());
  }

  /** Quem está na principal? Adota conta nova e corrige `ativa` se alguém trocou por fora. Chamar com `geral`. */
  async conferirPrincipalDentro(): Promise<string | null> {
    const id = await this.conferirDentro();
    return id === undefined ? this.ativaAtual : id;
  }

  /** `undefined`: a conta mudou por fora, e a de antes ainda não se pôde guardar. Nada mudou, e a próxima vez recomeça. */
  private async conferirDentro(): Promise<string | null | undefined> {
    if (this.ganchos.ocupado?.()) return undefined;
    const blob = await this.cred.ler(PRINCIPAL);
    this.anotarPrincipal(blob);
    if (!blob) {
      // vazia de verdade, nenhuma sessão usa mais por aqui a conta que entrou, e ela volta a ser uma parada
      if (this.pastaMuda && (await this.principalVazia())) this.pastaMuda.entrou = undefined;
      return null;
    }
    const perfil = await this.identidade(blob);
    if (!perfil) {
      if (this.pastaMuda && !this.hashP(blob)) this.pastaMuda.entrou = undefined; // a entrada ficou lá, sem o login: o mesmo caso
      return this.ativaAtual;
    }
    let id: string | null;
    let quem = perfil;
    let velho = false;
    if (this.provedor === "agy") {
      // O /usage do agy 1.5.x não devolve e-mail (provado no servidor em 30/11/2026): quem diz de quem é o login é o
      // `donoDoLogin`. Antes, sem saber, a conta de antes seguia constando, e a troca gravava este login na pasta dela (0.33.6).
      const dono = await this.donoDoLogin(blob);
      if (!dono || (dono.velho && !dono.id)) return this.semDono(blob, null, !dono);
      if (!dono.id && !(this.ganchos.podeEntrar?.(dono.email) ?? true)) return this.semDono(blob, dono.email, true);
      id = dono.id;
      velho = dono.velho;
      quem = { ...perfil, email: dono.email };
      // a conta casada mas ainda sem nome (importação que não descobriu o e-mail): o arquivo DELA declara o
      // e-mail (`id_token_email`) — é ele que vira o nome dela, lido da pasta dela, nunca da principal
      const c0 = id ? this.estado.contas[id]! : null;
      if (c0 && !c0.email) {
        const guardado = await this.cred.ler(c0.pasta).catch(() => null);
        const em = emailDoTokenDe(guardado, "agy");
        if (em) c0.email = em;
      }
    } else {
      id = this.contaDoPerfil(perfil);
    }
    const anterior = this.ativaAtual;
    // A principal tinha o token mais novo da conta que saiu; sem isto ele se perderia. A pasta que já tem um login mais novo
    // que o último visto fica como está: a troca que não firmou copiou para lá o que a sessão renovou (0.33.0). Vem antes de
    // qualquer mudança: a conta nova só entra com a de antes guardada.
    if (anterior !== id) {
      if (!(await this.guardarUltimaPrincipal(anterior, id))) return undefined;
    } else if (this.pastaMuda && this.principalMorta) {
      // quem espera a pasta é a troca que tira daqui o login morto (`trocarDentro`): o prazo dela segue correndo
      this.pastaMuda.entrou = undefined;
    } else this.pastaMuda = null;
    const nova = !id;
    if (!id) {
      const pasta = this.novaPasta();
      if (this.provedor === "agy" && !this.sombra) {
        try {
          await this.cred.gravar(pasta, blob); // já: a próxima vez que a pessoa mexer no arquivo ativo pode ser antes da troca
        } catch (e) {
          fs.rmSync(pasta, { recursive: true, force: true });
          throw e;
        }
      }
      id = this.registrar(quem, pasta, blob);
      await this.copiarParaConta(this.estado.contas[id]!);
      this.evento("conexao", `${quem.email} (${quem.org ?? "sem organização"}) estava em uso e entrou no rodízio.`, {
        conta: id,
        email: quem.email,
      });
    } else if (this.provedor === "agy" && !this.sombra && !velho && this.estado.principalAgy?.login !== this.marcaP(blob)) {
      // um login novo numa conta daqui, que sobe ao cofre; se não gravar na pasta agora, a troca grava
      if (this.estado.principalAgy) this.ganchos.aoRenovar?.(id);
      await this.guardarNaPasta(id, blob).catch((e: Error) => this.log.erro(`o login novo de ${quem.email} no agy não foi para a pasta dela: ${e.message}`));
    }
    if (this.ativaAtual !== id) {
      if (anterior) {
        this.evento("info", `A conta em uso mudou por fora do agente: agora é ${this.estado.contas[id]!.email}.`, {
          de: anterior,
          para: id,
        });
      }
      this.ativaAtual = id;
      this.pastaMuda = null;
      this.marcarLinha(id, this.agora());
      this.versaoAtual += 1;
      this.trocadaEmAtual = this.agora();
      if (anterior) this.ganchos.aoMudarPorFora?.(anterior);
    }
    const antes = this.ultimaPrincipal;
    this.ultimaPrincipal = velho ? null : [id, blob]; // o velho não vai para a pasta nem para o cofre
    if (!velho && antes && antes[0] === id && this.hashP(antes[1]) !== this.hashP(blob)) this.ganchos.aoRenovar?.(id);
    this.anotarDono(id, blob, velho);
    const c = this.estado.contas[id]!;
    c.precisaLogin = false;
    c.tokenExpiraEm = this.expiraP(blob) || null;
    if (nova) this.ganchos.aoConectar?.(id);
    return id;
  }

  // ------------------------------------------------------------------------------------------------ troca

  trocar(destino: string, motivo: string): Promise<{ ok: boolean; erro?: string; de?: string | null }> {
    return this.geral.com(() => this.trocarDentro(destino, motivo));
  }

  async trocarDentro(destino: string, motivo: string): Promise<{ ok: boolean; erro?: string; de?: string | null }> {
    if (this.sombra) {
      const chave = `${destino}|${motivo}`;
      if (this.ultimoFaria !== chave) {
        this.ultimoFaria = chave;
        this.log.faria(`trocar para ${this.estado.contas[destino]?.email ?? destino} (${motivo})`);
      }
      return { ok: false, erro: "modo sombra" };
    }
    const contas = this.estado.contas;
    const alvo = contas[destino];
    if (!alvo) return { ok: false, erro: "conta desconhecida" };
    if (this.ganchos.ocupado?.()) return { ok: false, erro: "há um login do agy aberto neste computador" };
    // o login vivo dela está na trilha de uma empresa: as duas renovariam o mesmo login
    if (this.trilhaDe(destino)) return { ok: false, erro: "a conta está na trilha de um projeto separado" };
    let atual = await this.cred.ler(PRINCIPAL);
    // A principal não tem login de conta nenhuma (vazia, só os logins MCP, ou um login morto de ninguém conhecido).
    let semConta = !this.hashP(atual);
    // O login da conta em uso morreu (0.16.4): o token segue na principal, mas ninguém consegue usá-lo. Vale como sem
    // conta: "já está nela" não serve (a reposição não fazia nada), e o login morto não vai para a pasta da conta.
    const morta = !semConta && !!this.principalMorta && this.principalMorta.hash === this.hashP(atual);
    if (morta) semConta = true;
    const noInicio = this.marcaP(atual);
    if (!morta && atual && !(await this.identidade(atual))) {
      // Sem login nenhum na principal (computador novo, ou o assistente saiu da conta) ou com um login que não vale
      // mais, não há conta em uso a proteger: a troca segue. Antes ela era adiada para sempre, e o computador novo
      // nunca recebia a conta que a nuvem mandou (12/10/2026).
      const motivo = await this.principalSemConta(atual);
      if (!motivo) {
        this.evento("erro", "Não consegui identificar a conta em uso (sem rede?); troca adiada.");
        return { ok: false, erro: "não consegui identificar a conta em uso" };
      }
      semConta = true;
      if (this.hashP(atual)) this.guardarCopiaDaPrincipal(atual);
      this.evento("info", `O assistente estava ${motivo}; a conta da troca entra no lugar.`);
    }
    // Principal sem conta: o que está nela não é login de ninguém daqui, então não vai para a pasta da conta que consta
    // em uso (antes ia, e apagava o login guardado dela), e "já está nela" não vale (a principal seguia vazia). O último
    // login visto dessa conta na principal, se for mais novo que o guardado, fica guardado (12/10/2026).
    const anterior = this.ativaAtual;
    const guardada = !semConta || (await this.guardarUltimaPrincipal(anterior));
    const de = semConta ? null : await this.conferirDentro();
    if (!guardada || de === undefined) return { ok: false, erro: "o login guardado da conta que saiu de uso não se leu; troca adiada" };
    if (de === destino) return { ok: true, de };
    // No agy, a leitura de uso é a da credencial ativa (o /usage só responde por ela): a última leitura de
    // verdade da conta que sai é AGORA, enquanto ela ainda é a ativa — depois da troca o número dela congela
    // (a leitura local da estacionada só zera os resets vencidos, lerUsoEstacionadaAgy). Sem isto, ela saía
    // com a leitura de até um ciclo atrás, e a decisão comparava a folga dela com um número velho. Uma falha
    // nesta leitura não segura a troca: a conta sai com a leitura que tinha.
    if (this.provedor === "agy" && de && de !== destino) {
      await this.lerUso(de, true).catch(() => undefined);
    }
    const r = await this.travaConta(destino).com(async () => {
      const p = await this.prepararDestino(destino, semConta);
      if (!p.ok) return p;
      const blobAlvo = p.blob;
      // Leitura estrita: se o chaveiro não respondeu, não dá para tratar a principal como vazia (perderia os logins
      // de MCP desta máquina e o token mais novo da conta que sai). Troca adiada.
      try {
        atual = this.cred.lerEstrito ? await this.cred.lerEstrito(PRINCIPAL) : await this.cred.ler(PRINCIPAL);
      } catch {
        this.evento("erro", "Não consegui ler a conta em uso no chaveiro; troca adiada.");
        return { ok: false, erro: "não consegui ler a conta em uso" };
      }
      if (this.provedor === "agy") {
        // sem conta, o que estava lá já foi visto acima; o que chegou no meio, não
        const erro = semConta && this.marcaP(atual) === noInicio ? null : await this.guardarAntesDeTrocar(atual);
        if (erro) return { ok: false, erro };
      } else if (atual && de && contas[de]) {
        await this.cred.gravar(contas[de]!.pasta, this.paraPasta(await this.lerParaPor(contas[de]!.pasta, atual), atual));
        await this.copiarParaConta(contas[de]!);
      }
      const nova = await this.paraPrincipal(atual, blobAlvo, destino);
      await this.cred.gravar(PRINCIPAL, nova);
      this.ultimaPrincipal = [destino, nova];
      this.anotarPrincipal(nova);
      this.anotarDono(destino, nova);
      return { ok: true };
    });
    if (!r.ok) return r;
    await this.copiarConta(this.claudeJsonDa(alvo), this.c.claudeJson);
    const t = this.agora();
    this.ativaAtual = destino;
    this.pastaMuda = null;
    this.marcarLinha(destino, t);
    this.proximaAtual = null;
    this.versaoAtual += 1;
    this.trocadaEmAtual = t;
    const p = de ? pctEfetivo(contas[de]!, t) : null;
    const p2 = pctEfetivo(alvo, t);
    const textoDe = de ? `${contas[de]!.email}${p !== null ? ` (${p.toFixed(0)}%)` : ""}` : "conta desconhecida";
    const textoPara = `${alvo.email}${p2 !== null ? ` (${p2.toFixed(0)}%)` : ""}`;
    this.evento(
      "troca",
      semConta ? `Pus ${textoPara} no assistente, que estava sem login. Motivo: ${motivo}.` : `Troquei de ${textoDe} para ${textoPara}. Motivo: ${motivo}.`,
      { de: de ?? anterior, para: destino, motivo },
    );
    this.salvar();
    // No agy, a primeira leitura da conta que entra é logo depois de ela virar a ativa (a única hora em que
    // o /usage responde por ela): sem isto, ela ficava com a leitura congelada de estacionada — ou sem
    // leitura nenhuma, se nunca tinha sido ativa — até o próximo ciclo, e é com o número dela que a decisão
    // trabalha a partir de agora. Falha aqui também não desfaz a troca, que já firmou.
    if (this.provedor === "agy") {
      await this.lerUso(destino, true).catch(() => undefined);
    }
    this.relogio.agendar(() => void this.conferirTroca(destino, de, 1), CONFERIR_TROCA_MS);
    // a conta que constava em uso saiu (a posse dela é solta depois), mesmo com a principal sem login
    return { ok: true, de: de ?? (anterior !== destino ? anterior : null) };
  }

  /**
   * O login de `destino` pronto para entrar no lugar de outro (a principal ou uma trilha): renovado antes quando está
   * perto de vencer, conferido com o perfil quando não foi lido há pouco, e recusado sem renovação. Chamar com a trava
   * da conta. `semConta`: a principal está sem login (a conta que consta em uso também renova).
   */
  private async prepararDestino(destino: string, semConta: boolean): Promise<{ ok: true; blob: Blob } | { ok: false; erro: string }> {
    const alvo = this.estado.contas[destino]!;
    // undefined: a pasta não respondeu. Não é uma conta sem login (não pede para entrar de novo), e o que se leu antes de uma
    // renovação pode já não valer (0.33.2).
    const ler = () => lerPasta(this.cred, alvo.pasta).catch(() => undefined);
    const mudo = { ok: false as const, erro: "o login guardado dela não se leu agora (o chaveiro não respondeu)" };
    let blobAlvo = await ler();
    if (blobAlvo === undefined) return mudo;
    if (blobAlvo && this.expiraP(blobAlvo) < this.agora() + RENOVAR_ANTES_S) {
      // Token perto de vencer: renova antes de pôr na principal, ainda com a conta travada. Com a principal sem conta,
      // vale também para a conta que consta em uso: o assistente saiu dela e ninguém aqui guarda um token mais novo.
      const renovou = await this.renovarDentro(destino, semConta);
      const depois = await ler();
      if (depois === undefined) return mudo;
      if (renovou === true) blobAlvo = depois;
      else if (renovou === false && this.expiraP(blobAlvo) <= this.agora()) {
        // Vencido e o assistente disse que o login morreu: na principal, ele só seria apagado pelo assistente, que
        // pede login (09/11/2026: o Corrigir repunha o mesmo login morto no AIR e dizia "corrigido").
        alvo.precisaLogin = true;
        this.evento("erro", `${alvo.email}: o login venceu e não renova mais; entre de novo nela pelo painel (Contas, Entrar de novo).`, { conta: destino });
        return { ok: false, erro: ERRO_LOGIN_MORTO };
      } else if (renovou !== "vivo" && semConta && destino === this.ativaAtual && this.provedor === "claude" && this.expiraP(blobAlvo) <= this.agora()) {
        const parada = this.naoReporVencido(destino, alvo, this.hashP(blobAlvo));
        if (parada) return parada;
      }
    }
    // Dentro da validade pelo relógio não quer dizer vivo: o provedor cancela o login quando a renovação dele é usada
    // em outro lugar. Uma cópia assim ia para o assistente, ele a apagava ao tentar renovar e a busca repunha a
    // mesma cópia de 10 em 10 minutos, sem a nuvem saber (16/11/2026). Sem leitura de uso recente com ela, o perfil
    // confere; recusado, renova antes, e o login morto volta como morto.
    if (blobAlvo && this.oauthP(blobAlvo).accessToken && this.expiraP(blobAlvo) > this.agora() && !this.loginLidoHaPouco(alvo)) {
      const { status } = await this.api.perfil(this.oauthP(blobAlvo).accessToken!);
      if (status === 401 || status === 403) {
        const renovou = await this.renovarDentro(destino, semConta);
        const depois = await ler();
        if (depois === undefined) return mudo;
        if (renovou === true) blobAlvo = depois;
        else if (renovou === false) {
          alvo.precisaLogin = true;
          this.evento("erro", `${alvo.email}: o login foi recusado e não renova mais; entre de novo nela pelo painel (Contas, Entrar de novo).`, { conta: destino });
          return { ok: false, erro: ERRO_LOGIN_MORTO };
        }
      }
    }
    if (!this.temRenovP(blobAlvo)) {
      alvo.precisaLogin = true;
      this.evento("erro", `${alvo.email} está sem login guardado; entre de novo pelo painel.`, { conta: destino });
      return { ok: false, erro: "conta sem login guardado" };
    }
    return { ok: true, blob: blobAlvo! };
  }

  /**
   * A conta em uso saiu do assistente (ou o login dela não abre mais lá), o login guardado venceu e a renovação tropeçou.
   * Ele volta uma vez, porque as sessões ainda podem renová-lo; o mesmo login não volta de novo (0.31.0). Antes, um
   * computador sem sessões repunha o mesmo login morto de 10 em 10 minutos, sem fim, e a nuvem nunca sabia (09/12/2026).
   * Vale a regra de sempre da renovação que tropeça: 3 horas assim, e a conta pede login.
   */
  private naoReporVencido(id: string, c: ContaLocal, hash: string | null): { ok: false; erro: string } | null {
    if (!hash || (this.repostoVencido[id] !== hash && this.principalMorta?.hash !== hash)) {
      if (hash) this.repostoVencido[id] = hash;
      return null;
    }
    if (this.tropecoDesde[id] === undefined) {
      this.evento("aviso", `${c.email}: o login venceu e não renovou agora; tento de novo a cada 10 minutos.`, { conta: id });
    }
    if (!this.tropecou(id, c, this.agora())) return { ok: false, erro: ERRO_LOGIN_VENCIDO };
    c.precisaLogin = true;
    this.evento("erro", `${c.email}: o login venceu e não renovou em 3 horas; entre de novo nela pelo painel (Contas, Entrar de novo).`, { conta: id });
    return { ok: false, erro: ERRO_LOGIN_MORTO };
  }

  /**
   * A principal não tem conta que valha a pena guardar? Devolve o motivo (para o evento) ou null quando pode ser só
   * falta de rede. Sem login: nada a guardar. Login vencido sem renovação: morto. Login vencido com renovação que a API
   * recusa e que ninguém renovou em 15 minutos: o assistente não está conseguindo usá-lo (é quando ele pede login).
   */
  async principalSemConta(atual: Blob): Promise<string | null> {
    const tok = this.oauthP(atual).accessToken;
    if (!tok) return "sem login";
    const vence = this.expiraP(atual);
    if (!vence || vence > this.agora()) return null;
    if (!this.temRenovP(atual)) return "com um login vencido e sem renovação";
    const { status } = await this.api.perfil(tok);
    if (status !== 401 && status !== 403) return null;
    const h = this.hashP(atual)!;
    const desde = (this.principalRecusadaDesde[h] ??= this.agora());
    return this.agora() - desde >= PRINCIPAL_MORTA_APOS_S ? "com um login que não abre mais" : null;
  }

  private principalRecusadaDesde: Record<string, number> = {};

  /** A cópia guardada da conta serviu numa leitura de uso há pouco (o login dela estava vivo agora mesmo). */
  private loginLidoHaPouco(c: ContaLocal): boolean {
    return !c.erro && c.fonte === "api" && c.lidoEm !== null && this.agora() - c.lidoEm < LOGIN_LIDO_HA_POUCO_S;
  }

  /**
   * A principal ficou sem a conta `id` (o assistente saiu dela): o último login dela visto na principal vai para a pasta
   * dela quando é mais novo que o guardado, a mesma regra de quando a conta muda por fora. Sem isso ele se perderia.
   * `false`: a pasta não respondeu, e quem chama não muda nada e tenta de novo na próxima vez (0.33.1). `entrou`: a conta
   * que está na principal agora (null, uma que o Reveza ainda não conhece); sem ela, a principal só ficou sem a de antes.
   */
  private async guardarUltimaPrincipal(id: string | null, entrou?: string | null): Promise<boolean> {
    if (!id || !this.estado.contas[id] || !this.ultimaPrincipal || this.ultimaPrincipal[0] !== id) return true;
    const pasta = this.estado.contas[id]!.pasta;
    const visto = this.ultimaPrincipal[1];
    let guardada: Blob | null = null;
    try {
      // a leitura comum diz "vazio" também quando o chaveiro não respondeu, e o vazio perde para qualquer login
      guardada = this.cred.lerEstrito ? await this.cred.lerEstrito(pasta) : await this.cred.ler(pasta);
    } catch (e) {
      // o que está lá e não é um login perde para o visto, como uma pasta vazia
      if (!(e instanceof EntradaIlegivel)) return this.esperouPasta(id, visto, entrou);
    }
    const copia = this.pastaMuda?.copia ?? null;
    this.pastaMuda = null;
    if (this.hashP(visto) !== this.hashP(guardada) && maisNovo(visto, guardada, this.provedor) >= 0) {
      await this.cred.gravar(pasta, this.paraPasta(guardada, visto));
    }
    if (copia) await this.tirarCopia(copia, pasta);
    return true;
  }

  /**
   * A cópia à parte feita enquanto a pasta não respondia sai quando ela já não faz falta: uma leitura nova mostra na pasta o
   * mesmo login, ou um emitido depois. Na dúvida (a leitura falhou, é outro login), a cópia fica (0.33.2).
   */
  private async tirarCopia(copia: CopiaAParte, pasta: string): Promise<void> {
    try {
      const b = this.cred.lerEstrito ? await this.cred.lerEstrito(pasta) : await this.cred.ler(pasta);
      const renovacao = this.oauthP(copia.login).refreshToken; // sem ele (a guarda do login), a cópia não tem nada que a pasta não tenha
      const mesmo = !!this.hashP(b) && this.hashP(b) === this.hashP(copia.login) && (!renovacao || this.oauthP(b).refreshToken === renovacao);
      const depois = this.temRenovP(b) && maisNovo(b, copia.login, this.provedor) > FOLGA_COPIA_S;
      if (!mesmo && !depois) return;
      fs.rmSync(copia.arquivo);
      this.log.info(`a pasta da conta já tem o login: tirei a cópia dele em ${copia.arquivo}`);
    } catch (e) {
      this.log.info(`a cópia do login em ${copia.arquivo} fica: ${(e as Error).message}`);
    }
  }

  /** A conta em uso mudou por fora, e a pasta da de antes não responde: desde quando, e quem entrou (`guardarUltimaPrincipal`). */
  private pastaMuda: { desde: number; copia: CopiaAParte | null; seguiu: boolean; entrou: string | null | undefined } | null = null;

  /**
   * Esta conta entrou na principal por fora, e a mudança ainda espera a pasta da outra. Para o agente ela consta como parada,
   * mas as sessões já usam o login dela: a cópia da pasta não se lê nem se renova, porque queimaria o delas.
   */
  entrouPorFora(id: string): boolean {
    return this.pastaMuda?.entrou === id;
  }

  /** A leitura comum da principal diz "vazio" também quando o chaveiro não respondeu: aqui, só o vazio de verdade. */
  private async principalVazia(): Promise<boolean> {
    if (!this.cred.lerEstrito) return true;
    return this.cred.lerEstrito(PRINCIPAL).then((b) => !b, (e) => e instanceof EntradaIlegivel);
  }

  /**
   * Sem saber o que está na pasta, gravar poderia pôr um login velho por cima do novo, e seguir soltaria a conta com o velho:
   * espera. O último login visto fica já numa cópia à parte, porque o agente pode parar no meio. Uma pasta que não responde
   * nunca não pode segurar a conta em uso para sempre: passado o prazo, a mudança segue.
   */
  private esperouPasta(id: string, visto: Blob, entrou: string | null | undefined): boolean {
    const t = this.agora();
    const email = this.estado.contas[id]!.email;
    if (!this.pastaMuda) this.log.erro(`a conta em uso mudou, e o login guardado de ${email} não se leu (o chaveiro não respondeu): espero ele responder`);
    const muda = (this.pastaMuda ??= { desde: t, copia: null, seguiu: false, entrou });
    muda.entrou = entrou;
    muda.copia ??= this.guardarCopiaDaPrincipal(visto);
    if (t - muda.desde < PASTA_MUDA_S) return false;
    if (!muda.seguiu) this.log.erro(`o login guardado de ${email} não se lê há ${Math.floor((t - muda.desde) / 60)} min: sigo sem ele`);
    muda.seguiu = true;
    return true;
  }

  /** Cópia do login que sai daqui sem ter dono no Reveza: nada se perde, mesmo login morto. Null: não gravou. */
  guardarCopiaDaPrincipal(atual: Blob): CopiaAParte | null {
    try {
      const pasta = path.join(this.c.base, "copias");
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      let arq = path.join(pasta, `principal-${this.agora()}.json`);
      for (let n = 2; fs.existsSync(arq); n++) arq = path.join(pasta, `principal-${this.agora()}-${n}.json`); // duas no mesmo segundo
      const login = this.provedor === "agy" ? atual : this.soLoginP(atual); // no agy, o resto do arquivo diz de quem ele é
      fs.writeFileSync(arq, JSON.stringify(login), { mode: 0o600 });
      this.log.info(`login antigo da principal guardado em ${arq}`);
      return { arquivo: arq, login };
    } catch (e) {
      this.log.erro(`cópia do login antigo da principal: ${(e as Error).message}`);
      return null;
    }
  }

  /** Corrida com uma sessão que renovava o token da conta que saiu: se a principal voltou para ela, refaz. */
  conferirTroca(destino: string, de: string | null, tentativa: number): Promise<void> {
    return this.geral.com(async () => {
      try {
        if (this.ganchos.ocupado?.()) return;
        const blob = await lerPasta(this.cred, PRINCIPAL); // sem resposta, é erro: tenta de novo (0.33.2)
        const perfil = blob ? await this.identidade(blob) : null;
        const id = perfil ? this.contaDoPerfil(perfil) : null;
        if (id === destino || this.ativaAtual !== destino) return;
        if (id && id === de && tentativa <= 3) {
          const pastaDe = this.estado.contas[de]!.pasta;
          await this.cred.gravar(pastaDe, this.paraPasta(await this.lerParaPor(pastaDe, blob), blob));
          const alvo = await lerPasta(this.cred, this.estado.contas[destino]!.pasta);
          const nova = await this.paraPrincipal(blob, alvo, destino);
          await this.cred.gravar(PRINCIPAL, nova);
          this.ultimaPrincipal = [destino, nova];
          this.anotarDono(destino, nova);
          this.evento("info", "Uma sessão renovou o login antigo no meio da troca; refiz a troca.");
          this.relogio.agendar(() => void this.conferirTroca(destino, de, tentativa + 1), CONFERIR_TROCA_MS);
        } else if (tentativa > 3) {
          // o motivo e os ids das contas (os da nuvem) fazem a nuvem mandar o alerta pelos canais (0023)
          const nuvemDe = id ? this.estado.contas[id]?.contaId ?? null : null;
          this.evento("erro", "A troca não firmou depois de 3 tentativas; a principal continua em outra conta.",
            { motivo: "troca_falhou", de: nuvemDe, para: this.estado.contas[destino]?.contaId ?? null });
        }
      } catch (e) {
        this.log.erro(`conferir a troca: ${(e as Error).message}`);
        // uma leitura que falhou não diz que a troca firmou: confere de novo (0.33.2)
        if (tentativa <= 3) this.relogio.agendar(() => void this.conferirTroca(destino, de, tentativa + 1), CONFERIR_TROCA_MS);
      } finally {
        this.salvar();
      }
    });
  }

  /**
   * O login novo de uma conta do Claude em uso vai para onde as sessões o leem: a principal, ou a trilha de um projeto (0.34.0; antes ia
   * só para a pasta dela: as sessões e o cofre seguiam com o velho, e a troca seguinte o gravava por cima do novo). Com o login guardado,
   * quem o leva até lá é a guarda. Falso: não se leu ou não gravou, e nada mudou. Chamar com `geral`.
   */
  async porEmUso(id: string, novo: Blob): Promise<boolean> {
    const c = this.estado.contas[id];
    const entrada = this.entradaDe(id);
    if (this.provedor !== "claude" || this.sombra || !c || entrada === c.pasta || this.estado.guardado?.conta === id) return true;
    try {
      return await this.travaConta(id).com(async () => {
        const atual = await lerPasta(this.cred, entrada);
        // o que está lá não é desta conta: o último login visto dela não vale mais que o novo, e quem cuida de lá é a conferência de sempre
        const deixar = (): true => {
          if (this.ultimaPrincipal?.[0] === id) this.ultimaPrincipal = null;
          return true;
        };
        if (!this.hashP(atual)) return deixar();
        if (entrada !== PRINCIPAL || !(await this.principalEhDe(id, atual))) {
          // a pergunta é uma só: a API que falha agora e responde logo depois não pode tirar um login sem cópia
          const seSabe = !!(await this.identidade(atual).catch(() => null));
          if (seSabe && (await this.loginDeOutraConta(id, atual))) return deixar();
          // a API não diz de quem é: o que ainda vale fica, até ela dizer; o vencido sai com uma cópia
          if (!seSabe && (this.expiraP(atual) > this.agora() || !this.copiarSemDono(atual!))) return false;
        }
        const nova = this.comLoginP(atual, this.soLoginP(novo));
        await this.cred.gravar(entrada, nova);
        if (entrada !== PRINCIPAL) return true;
        this.ultimaPrincipal = [id, nova];
        this.anotarPrincipal(nova);
        this.ganchos.aoRenovar?.(id); // se o registro na nuvem falhar logo depois, a busca sobe este login
        return true;
      });
    } catch (e) {
      const marca = this.marcaP(novo);
      if (this.naoValeu !== marca) this.log.erro(`o login novo de ${c.email} ainda não entrou em uso: ${(e as Error).message}; tento de novo a cada minuto`);
      this.naoValeu = marca;
      return false;
    }
  }

  // ------------------------------------------------------------------------------------------------ trilhas (0.18.0)

  /** O login mais novo da conta que sai da trilha volta à pasta dela (as sessões da empresa o renovaram lá). */
  private async guardarDaTrilha(t: TrilhaLocal, id: string, blob: Blob | null): Promise<void> {
    const c = this.estado.contas[id];
    if (!c || !this.hashP(blob)) return;
    if (await this.loginDeOutraConta(id, blob)) {
      // alguém entrou noutra conta dentro da trilha: o login fica guardado, mas não na pasta desta conta
      this.guardarCopiaDaPrincipal(blob!);
      this.evento("aviso", `A trilha de ${t.nome} estava num login que não é de ${c.email}; guardei uma cópia dele e não o pus na pasta da conta.`, { conta: id, empresa: t.empresa });
      return;
    }
    const guardada = await this.cred.ler(c.pasta);
    if (this.hashP(guardada) === this.hashP(blob)) return;
    await this.cred.gravar(c.pasta, this.comLoginP(guardada, this.soLoginP(blob!)));
  }

  /**
   * Põe a conta `destino` na trilha `t`: o mesmo preparo da troca da principal, e o login da conta que estava na trilha
   * volta à pasta dela. A principal não muda. Devolve a conta que saiu (a posse dela é solta depois da conferência).
   */
  trocarTrilha(t: TrilhaLocal, destino: string, motivo: string): Promise<{ ok: boolean; erro?: string; de?: string | null }> {
    return this.geral.com(async () => {
      const alvo = this.estado.contas[destino];
      if (!alvo) return { ok: false, erro: "conta desconhecida" };
      if (destino === this.ativaAtual || this.entrouPorFora(destino)) return { ok: false, erro: "a conta está em uso na principal" };
      const outra = this.trilhaDe(destino);
      if (outra && outra.empresa !== t.empresa) return { ok: false, erro: "a conta está na trilha de outro projeto" };
      if (t.conta === destino) return { ok: true, de: null };
      if (this.sombra) {
        this.log.faria(`pôr ${alvo.email} na trilha de ${t.nome} (${motivo})`);
        return { ok: false, erro: "modo sombra" };
      }
      const de = t.conta && this.estado.contas[t.conta] ? t.conta : null;
      const r = await this.travaConta(destino).com(async () => {
        const p = await this.prepararDestino(destino, false);
        if (!p.ok) return p;
        let atual: Blob | null;
        try {
          atual = this.cred.lerEstrito ? await this.cred.lerEstrito(t.pasta) : await this.cred.ler(t.pasta);
        } catch {
          this.evento("erro", `Não consegui ler o login da trilha de ${t.nome}; troca adiada.`, { empresa: t.empresa });
          return { ok: false, erro: "não consegui ler o login da trilha" };
        }
        if (de) await this.guardarDaTrilha(t, de, atual);
        else if (this.hashP(atual)) this.guardarCopiaDaPrincipal(atual!); // login sem dono conhecido na trilha: nada se perde
        await this.cred.gravar(t.pasta, this.comLoginP(atual, this.soLoginP(p.blob)));
        return { ok: true };
      });
      if (!r.ok) return r;
      const agora = this.agora();
      t.conta = destino;
      t.versao += 1;
      t.trocadaEm = agora;
      t.linha.push([agora, destino]);
      t.linha.splice(0, Math.max(0, t.linha.length - 500));
      const pct = (id: string) => {
        const v = pctEfetivo(this.estado.contas[id]!, agora);
        return v !== null ? ` (${v.toFixed(0)}%)` : "";
      };
      this.evento(
        "troca",
        de
          ? `${t.nome}: troquei de ${this.estado.contas[de]!.email}${pct(de)} para ${alvo.email}${pct(destino)}. Motivo: ${motivo}.`
          : `${t.nome}: ${alvo.email}${pct(destino)} entrou na trilha do projeto. Motivo: ${motivo}.`,
        { de, para: destino, motivo, empresa: t.empresa },
      );
      this.salvar();
      this.relogio.agendar(() => void this.conferirTrilha(t.empresa, destino, de, 1), CONFERIR_TROCA_MS);
      return { ok: true, de };
    });
  }

  /** Corrida com uma sessão da trilha que renovava o login antigo no meio da troca: refaz, como na principal. */
  conferirTrilha(empresa: string, destino: string, de: string | null, tentativa: number): Promise<void> {
    return this.geral.com(async () => {
      const t = this.estado.trilhas?.[empresa];
      if (!t || t.conta !== destino || !de) return;
      try {
        const blob = await lerPasta(this.cred, t.pasta);
        const perfil = blob ? await this.identidade(blob) : null;
        const id = perfil ? this.contaDoPerfil(perfil) : null;
        if (id === destino) return;
        if (id && id === de && tentativa <= 3) {
          await this.guardarDaTrilha(t, de, blob);
          const alvo = await lerPasta(this.cred, this.estado.contas[destino]!.pasta);
          await this.cred.gravar(t.pasta, this.comLoginP(blob, this.soLoginP(alvo)));
          this.evento("info", `${t.nome}: uma sessão renovou o login antigo no meio da troca; refiz a troca.`, { empresa });
          this.relogio.agendar(() => void this.conferirTrilha(empresa, destino, de, tentativa + 1), CONFERIR_TROCA_MS);
        } else if (tentativa > 3) {
          this.evento("erro", `${t.nome}: a troca não firmou depois de 3 tentativas; a trilha continua em outra conta.`, {
            motivo: "troca_falhou",
            empresa,
            de: id ? this.estado.contas[id]?.contaId ?? null : null,
            para: this.estado.contas[destino]?.contaId ?? null,
          });
        }
      } catch (e) {
        this.log.erro(`conferir a troca da trilha: ${(e as Error).message}`);
        // aqui ninguém mais percebe que as sessões seguem na conta de antes, que está de saída (0.33.2)
        if (tentativa <= 3) this.relogio.agendar(() => void this.conferirTrilha(empresa, destino, de, tentativa + 1), CONFERIR_TROCA_MS);
      } finally {
        this.salvar();
      }
    });
  }

  /**
   * A trilha ficou sem conta (a nuvem a soltou: nenhuma sessão dela há 10 minutos, ou a conta saiu): o login mais novo
   * volta à pasta da conta e sai da trilha (ninguém mais o renova lá). Devolve a conta que saiu, ou null quando não deu
   * para ler a trilha agora (fica para a próxima busca).
   */
  liberarTrilha(t: TrilhaLocal, motivo: string): Promise<string | null> {
    return this.geral.com(async () => {
      const id = t.conta;
      if (!id) return null;
      if (this.sombra) {
        this.log.faria(`tirar ${this.estado.contas[id]?.email ?? id} da trilha de ${t.nome} (${motivo})`);
        return null;
      }
      const ok = await this.travaConta(id).com(async () => {
        let atual: Blob | null;
        try {
          atual = this.cred.lerEstrito ? await this.cred.lerEstrito(t.pasta) : await this.cred.ler(t.pasta);
        } catch {
          return false;
        }
        await this.guardarDaTrilha(t, id, atual);
        await this.cred.apagar(t.pasta);
        return true;
      });
      if (!ok) return null;
      const agora = this.agora();
      t.conta = null;
      t.versao += 1;
      t.trocadaEm = agora;
      t.linha.push([agora, ""]);
      t.linha.splice(0, Math.max(0, t.linha.length - 500));
      this.evento("info", `${t.nome}: ${this.estado.contas[id]?.email ?? "a conta"} saiu da trilha do projeto (${motivo}).`, { conta: id, empresa: t.empresa });
      this.salvar();
      return id;
    });
  }

  // ------------------------------------------------------------------------------------------------ renovação

  renovarSeguro(id: string): Promise<ResultadoRenovar> {
    return this.travaConta(id).com(() => this.renovarDentro(id));
  }

  /**
   * O login guardado da conta em uso (0.32.0, guardado.ts): o token de renovação está só na pasta dela, e quem o gira é o
   * agente. O assistente só renova o que venceu, então a validade da pasta vai para o passado antes; sem renovar, volta.
   * `olhar` leva o acesso novo às sessões assim que ele aparece na pasta. Chamar com `geral`: quem a pegasse no meio
   * deixaria as sessões com o acesso já cancelado até terminar.
   *
   * Responde quando o login nasce, e a trava da conta só sai com o programa: ele ainda tem o token na mão, e um que dormiu no
   * meio pode girá-lo ao acordar. Até lá, a marca não sobe e a conta não é solta (quem faz os dois olha esta trava).
   */
  renovarGuardado(id: string, olhar: Olhar): Promise<ResultadoRenovar> {
    return new Promise((pronto, falhou) => {
      void this.travaConta(id).com(async () => {
        const a: Acompanha = { olhar };
        await this.renovarGuardadoDentro(id, a).then(pronto, falhou);
        await a.resto;
      });
    });
  }

  private async renovarGuardadoDentro(id: string, a: Acompanha): Promise<ResultadoRenovar> {
    const c = this.estado.contas[id];
    const antes = c ? await lerPasta(this.cred, c.pasta) : null;
    if (!c || !antes || !this.temRenovP(antes)) return false;
    const comValidade = (b: Blob, ms: number | undefined): Blob => ({ ...b, claudeAiOauth: { ...this.oauthP(b), expiresAt: ms } });
    await this.cred.gravar(c.pasta, comValidade(antes, this.relogio.agoraMs() - 1000));
    const r = await this.renovarDentro(id, true, a);
    if (r !== true) {
      const ficou = await lerPasta(this.cred, c.pasta);
      if (ficou && this.hashP(ficou) === this.hashP(antes)) await this.cred.gravar(c.pasta, comValidade(ficou, this.oauthP(antes).expiresAt));
    }
    return r;
  }

  /** A API recusou o login desta conta na última leitura (401: não vale mais, mesmo dentro da validade). */
  acessoRecusado(id: string): boolean {
    return this.leituraAnotada[id] === 401;
  }

  /**
   * Renova o login de uma conta ESTACIONADA pelo próprio assistente, na pasta dela. Chamar com a trava da conta.
   * `principalSemConta`: a conta que consta em uso também renova, porque o assistente saiu dela (a principal não guarda
   * um token mais novo). Com ela na principal, renovar a cópia da pasta queimaria o login que as sessões usam.
   */
  async renovarDentro(id: string, principalSemConta = false, a?: Acompanha): Promise<ResultadoRenovar> {
    const c = this.estado.contas[id];
    if (!c) return false;
    if ((id === this.ativaAtual && !principalSemConta) || this.entrouPorFora(id)) return "bloqueado";
    // na trilha de uma empresa, as sessões de lá renovam: a cópia da pasta queimaria o login delas
    if (this.trilhaDe(id)) return "bloqueado";
    if (this.sombra) {
      this.log.faria(`renovar o login de ${c.email}`);
      return "bloqueado";
    }
    if (!this.ganchos.podeRenovar(id)) return "bloqueado";
    const antes = this.expiraP(await this.cred.ler(c.pasta));
    const comecou = this.agora();
    let morto = false;
    let vivo = false;
    const motivos: string[] = [];
    for (const tentativa of [0, 1] as const) {
      // o computador pode ter dormido na primeira: com a posse vencida, a conta já pode ser de outro (0.33.1)
      if (tentativa && !this.ganchos.podeRenovar(id)) return "bloqueado";
      // no login guardado, quem conferiu a posse foi a guarda, antes de começar: aqui, o sono aparece na demora
      if (tentativa && a && this.agora() - comecou > RENOVAR_PASSO_S + 60) return "bloqueado";
      let r: Resultado | void;
      let nasceu = false;
      try {
        if (a) ({ r, nasceu } = await this.renovarOlhando(c.pasta, tentativa, a));
        else r = await this.cli.renovar(c.pasta, tentativa);
      } catch {
        motivos.push("não rodou");
        continue;
      }
      const depois = nasceu ? Infinity : this.expiraP(await this.cred.ler(c.pasta));
      if (depois > antes && depois > this.agora() + RENOVAR_ANTES_S) {
        delete this.tropecoDesde[id];
        delete this.recusaAnotada[id];
        // o de antes não renova mais: a cópia da nuvem precisa ser esta (22/12/2026)
        this.ganchos.aoRenovar?.(id);
        return true;
      }
      if (r && LOGIN_MORTO.test(`${r.saida}\n${r.erro}`)) morto = true;
      vivo = tentativa === 1 && loginRespondeu(r);
      motivos.push(tipoDaRecusa(r));
    }
    // a chamada que respondeu agora vale mais que o que a conferência disse antes dela
    if (vivo) return "vivo";
    // o motivo, uma vez por episódio: sem ele, a causa do login que cai sozinho fica só em hipótese
    const motivo = `conferência: ${motivos[0]}; chamada curta: ${motivos[1]}`;
    if (this.recusaAnotada[id] !== motivo) {
      this.recusaAnotada[id] = motivo;
      this.log.erro(`o login de ${c.email} não renovou (${motivo})`);
    }
    return morto ? false : "momentaneo";
  }

  /**
   * Uma chamada do assistente com alguém olhando a pasta: acaba quando o login novo nasceu, e não quando o programa sai (a
   * chamada curta ainda espera a resposta do modelo). Ele termina sozinho, no prazo de sempre, e o que disser já não importa.
   */
  private async renovarOlhando(pasta: string, tentativa: 0 | 1, a: Acompanha): Promise<{ r: Resultado | void; nasceu: boolean }> {
    let acabou = false;
    const chamada = this.cli.renovar(pasta, tentativa);
    const fim = () => void (acabou = true);
    const resto = chamada.then(fim, fim);
    if (await a.olhar(() => acabou).catch(() => false)) {
      a.resto = resto;
      return { r: undefined, nasceu: true };
    }
    return { r: await chamada, nasceu: false };
  }

  /**
   * O login funciona (renovou agora, ou o assistente respondeu com ele) e a leitura de uso não veio: a conta não pede
   * login (0.31.0). Antes, 3 horas assim a marcavam como caída, e só entrar de novo a trazia de volta (12/12/2026).
   */
  private vivaSemLeitura(id: string, c: ContaLocal, t: number, motivo: string): void {
    delete this.tropecoDesde[id];
    this.ultimaLeitura[id] = t + RECUO_RENOVAR_S - LER_ESTACIONADA_S;
    c.precisaLogin = false;
    c.erro = `o login funciona, mas ${motivo}; tento de novo em 30 min`;
  }

  /**
   * A renovação tropeçou (sem o assistente dizer que o login morreu): tenta de novo em 30 minutos e só pede login depois
   * de 3 horas tropeçando. Devolve true quando chegou a hora de pedir.
   */
  private tropecou(id: string, c: ContaLocal, t: number): boolean {
    const desde = (this.tropecoDesde[id] ??= t);
    if (t - desde >= PEDIR_LOGIN_APOS_S) {
      delete this.tropecoDesde[id];
      return true;
    }
    // a conta em uso é lida a cada ciclo: só a parada tem o prazo da leitura empurrado
    if (id !== this.ativaAtual) this.ultimaLeitura[id] = t + RECUO_RENOVAR_S - LER_ESTACIONADA_S;
    c.erro = "o login não renovou agora (sem o assistente dizer que ele venceu); tento de novo em 30 min";
    return false;
  }

  // ------------------------------------------------------------------------------------------------ leitura de uso

  /** `renovada`: esta leitura é a de logo depois de uma renovação que pegou (não renova outra vez por ela). */
  async lerUso(id: string, forcar = false, renovada = false): Promise<void> {
    const t = this.agora();
    const c = this.estado.contas[id];
    if (!c) return;
    if ((this.recuo[id] ?? 0) > t && !forcar) return;
    const ativa = id === this.ativaAtual;
    if (ativa && this.ganchos.ocupado?.()) return;
    // a principal já é de outra conta: o número dela não é o desta, e a que entrou não é uma parada (`entrouPorFora`)
    if (ativa ? this.pastaMuda?.entrou !== undefined : this.entrouPorFora(id)) return;
    // Conta estacionada do agy: a leitura dela é LOCAL, sem chamar o programa (lerUsoEstacionadaAgy). Pela API,
    // o /usage responderia os números da ativa e eles seriam gravados nela — foi o que a prova no servidor
    // mostrou (docs/AGY.md). A do Claude estacionada segue lendo pela API, com o token dela, como sempre.
    if (this.provedor === "agy" && !ativa && !this.trilhaDe(id)) return this.lerUsoEstacionadaAgy(id, t);
    // na trilha de uma empresa, o login vivo é o da pasta da trilha, e quem renova são as sessões de lá
    const trilha = ativa ? null : this.trilhaDe(id);
    const parada = !ativa && !trilha;
    const blob = await (parada ? lerPasta(this.cred, c.pasta).catch(() => undefined) : this.cred.ler(ativa ? PRINCIPAL : trilha!.pasta));
    if (blob === undefined) {
      // a pasta não respondeu: não é uma conta sem login, e quem está com ela não tem por que entrar de novo (0.33.2)
      c.erro = "o login guardado não se leu agora (o chaveiro não respondeu)";
      this.ultimaLeitura[id] = t;
      return;
    }
    let o = this.oauthP(blob);
    if (!o.accessToken) {
      if (!ativa && !trilha) {
        c.precisaLogin = true;
        c.erro = "sem login guardado";
        // 0.26.1: a parada que pede login volta no prazo das paradas, não a cada ciclo (com a nuvem, cada leitura é
        // uma posse curta; o login que volta pelo cofre chega na leitura seguinte, e o Corrigir lê na hora)
        this.ultimaLeitura[id] = t;
      }
      return;
    }
    let exp = this.expiraP(blob);
    if (exp && exp < t + VENCIDO_EM_S) {
      if (ativa) {
        c.erro = "token da conta em uso vencido; as sessões renovam na próxima chamada";
        // As sessões não renovaram e a API recusa o login há 15 min: ele morreu (caso de 16/11/2026: o computador
        // ficou dias assim, sem ler o uso e sem trocar, com o assistente pedindo login). Vira "sem login" para a
        // busca repor a conta; se a cópia do cofre também estiver morta, a troca avisa a nuvem e ela manda outra.
        const motivo = exp <= t ? await this.principalSemConta(blob!) : null;
        if (motivo) {
          const h = this.hashP(blob)!;
          if (this.principalMorta?.hash !== h) {
            this.principalMorta = { desde: t, hash: h };
            this.evento("erro", `O assistente está ${motivo} em ${c.email} (as sessões não conseguem usá-lo); reponho a conta ou troco para outra.`, { conta: id });
          }
          c.erro = `o assistente está ${motivo}`;
        }
        return;
      }
      if (trilha) {
        c.erro = "token da trilha vencido; as sessões do projeto renovam na próxima chamada";
        return;
      }
      const r = await this.renovarSeguro(id);
      if (r === "bloqueado") {
        c.erro = this.sombra ? "modo sombra: o login precisaria ser renovado" : "o login venceu; renova quem tiver a posse";
        return;
      }
      if (r === "vivo") return this.vivaSemLeitura(id, c, t, "a validade dele não mudou");
      if (r === "momentaneo" && !this.tropecou(id, c, t)) return;
      if (r !== true) {
        c.precisaLogin = true;
        c.erro = "não consegui renovar o login";
        this.ultimaLeitura[id] = t; // 0.26.1: o assistente tenta de novo no prazo das paradas, não a cada ciclo
        this.evento("erro", `${c.email}: o login venceu e não renovou; entre de novo pelo painel.`, { conta: id });
        return;
      }
      const novo = await this.cred.ler(c.pasta);
      o = this.oauthP(novo);
      exp = this.expiraP(novo);
    }
    const lidaAntes = this.ultimaLeitura[id];
    const { status, janelas } = await this.api.uso(o.accessToken!);
    // esta demorou (foi largada pelo caminho), e outra leitura terminou no meio: o número de lá é o mais novo
    if (this.agora() - t > LEITURA_LONGA_S && this.ultimaLeitura[id] !== lidaAntes) return;
    this.ultimaLeitura[id] = t;
    if (id === this.ativaAtual && !ativa) return; // virou a ativa durante a leitura; o número é de antes da troca
    if (!trilha && this.trilhaDe(id)) return; // entrou numa trilha durante a leitura
    if (status !== 200 && this.leituraAnotada[id] !== status) this.log.info(`[uso] a leitura de ${c.email} não veio (${status || "rede"})`);
    if (status === 200) delete this.leituraAnotada[id];
    else this.leituraAnotada[id] = status;
    if (status === 200 && janelas) {
      delete this.tropecoDesde[id];
      Object.assign(c, { janelas, lidoEm: t, fonte: "api", erro: null, precisaLogin: false, tokenExpiraEm: exp || null });
    } else if (status === 429) {
      this.recuo[id] = t + RECUO_429_S;
      c.erro = "leitura de uso limitada pelo provedor; tento de novo em 10 min";
    } else if ((status === 401 || status === 403) && !ativa && !trilha) {
      const r = renovada ? "vivo" : await this.renovarSeguro(id);
      if (r === true) return this.lerUso(id, true, true);
      if (r === "vivo") return this.vivaSemLeitura(id, c, t, `a leitura de uso foi recusada (${status})`);
      if (r === "bloqueado") {
        c.erro = `login recusado (${status}); renova quem tiver a posse`;
        return;
      }
      if (r === "momentaneo" && !this.tropecou(id, c, t)) return;
      c.precisaLogin = true;
      c.erro = `login recusado (${status})`;
    } else {
      c.erro = `leitura falhou (${status || "rede"})`;
    }
  }

  /**
   * A "leitura" de uma conta ESTACIONADA do agy, sem chamar o programa dele: o `/usage` responde sempre pela
   * credencial ativa deste computador (provado no servidor em 30/11/2026, docs/AGY.md), então o número que ele
   * devolveria é o da conta em uso, não o dela — gravar isso nela mentiria para a decisão da "mais livre".
   * Como a cota de uma conta parada não anda (ela só renova, no horário de reset de cada janela), a leitura
   * dela é a última que ela teve de verdade — gravada enquanto ela era a ativa (na entrada e na saída dela,
   * ver trocarDentro) — com o relógio por cima: janela cujo reset já passou volta a 0%. E o `lidoEm` anda
   * junto: com os resets conferidos pelo relógio, essa leitura segue valendo para a decisão (é o que mantém a
   * estacionada entre as candidatas, como a leitura fresca de API mantém a do Claude). Conta que nunca teve
   * leitura segue sem leitura, como a do Claude: fora das candidatas (decisao.ts, `leituraValida`), nunca
   * como se estivesse em 0% — ela ganha a primeira leitura ao virar a ativa.
   */
  private async lerUsoEstacionadaAgy(id: string, t: number): Promise<void> {
    const c = this.estado.contas[id]!;
    this.ultimaLeitura[id] = t;
    const blob = await lerPasta(this.cred, c.pasta).catch(() => undefined);
    if (blob === undefined) {
      c.erro = NAO_SE_LEU; // e a leitura de antes não ganha hora nova (0.33.3)
      return;
    }
    if (c.erro === NAO_SE_LEU) c.erro = null;
    if (!this.oauthP(blob).accessToken) {
      c.precisaLogin = true;
      c.erro = "sem login guardado";
      return;
    }
    c.tokenExpiraEm = this.expiraP(blob) || null;
    if (!c.janelas?.length || c.lidoEm === null) return; // nunca leu: segue sem leitura, e não a de outra conta
    c.janelas = c.janelas.map((j) =>
      j.resetEm && j.resetEm <= t && j.pct !== null && j.pct !== undefined ? { ...j, pct: 0 } : j,
    );
    c.lidoEm = t;
    c.erro = null;
    c.precisaLogin = false;
  }

  /**
   * De quem é a sessão que mandou a medida ou o limite, pela conta que o mod leu com a credencial da própria sessão:
   * `ativa`; `atrasada`, numa conta deste computador que não é a em uso (a sessão não releu o login depois da troca, ou
   * tem login próprio numa dessas contas); `outra`, num login que o Reveza não conhece (o app de desktop numa conta de
   * fora, um token no ambiente); `desconhecida` (mod antigo, perfil fora do ar), que segue como antes. Relato de um
   * usuário (22/10/2026): o app de desktop, com login próprio numa conta A, carregava o mod e o uso dele ia para a B.
   */
  contaDaSessao(corpo: Record<string, unknown>): SituacaoDaSessao {
    const c = corpo.conta;
    if (!c || typeof c !== "object") return "desconhecida";
    const d = c as Record<string, unknown>;
    if (d.fora === true) return "outra";
    const conta = typeof d.accountUuid === "string" ? d.accountUuid : null;
    const org = typeof d.orgUuid === "string" ? d.orgUuid : null;
    const a = this.ativaAtual ? this.estado.contas[this.ativaAtual] : null;
    if (!conta || !org || !a?.accountUuid || !a.orgUuid) return "desconhecida";
    if (a.accountUuid === conta && a.orgUuid === org) return "ativa";
    // o app de desktop numa conta deste computador está noutra conta (login próprio), não atrasado na troca
    return this.contaDeOutraSessao(corpo) && !LOGIN_PROPRIO.has(String(corpo.entrada ?? "")) ? "atrasada" : "outra";
  }

  /** A conta deste computador, fora a em uso, em que a sessão está (pela conta que o mod leu). */
  contaDeOutraSessao(corpo: Record<string, unknown>): string | null {
    const d = corpo.conta as Record<string, unknown> | undefined;
    if (!d || typeof d.accountUuid !== "string" || typeof d.orgUuid !== "string") return null;
    // provedor: só casa conta do Claude (a do agy não tem código de conta e aqui ele é texto)
    for (const [id, c] of Object.entries(this.estado.contas)) {
      if (id !== this.ativaAtual && c.accountUuid === d.accountUuid && c.orgUuid === d.orgUuid) return id;
    }
    return null;
  }

  /** A conta deste computador em que a sessão está, pela conta que o mod leu (null: de fora, ou mod antigo). */
  contaDoCorpo(corpo: Record<string, unknown>): string | null {
    const d = corpo.conta as Record<string, unknown> | undefined;
    if (!d || typeof d !== "object" || typeof d.accountUuid !== "string" || typeof d.orgUuid !== "string") return null;
    // provedor: só casa conta do Claude (a do agy não tem código de conta e aqui ele é texto)
    for (const [id, c] of Object.entries(this.estado.contas)) if (c.accountUuid === d.accountUuid && c.orgUuid === d.orgUuid) return id;
    return null;
  }

  /**
   * O mod mostra à sessão que ela está noutra conta: login de fora, ou uma conta deste computador passados 2 minutos da
   * troca (antes disso é só a sessão que ainda não releu o login).
   */
  sessaoDeOutraConta(corpo: Record<string, unknown>): boolean {
    const s = this.contaDaSessao(corpo);
    return s === "outra" || (s === "atrasada" && this.agora() - (this.trocadaEmAtual || 0) > SAIU_HA_POUCO_S);
  }

  /** Uso que uma sessão mandou (de graça, ao vivo). Devolve true quando entrou. */
  medidaDaSessao(corpo: Record<string, unknown>): boolean {
    const t = this.agora();
    const ativa = this.ativaAtual;
    if (!ativa || !this.estado.contas[ativa] || t - (this.trocadaEmAtual || 0) < IGNORAR_MEDIDA_APOS_TROCA_S) return false;
    // o número é de outra conta: na conta em uso ele mentiria para o painel e para a decisão da troca
    const situacao = this.contaDaSessao(corpo);
    if (situacao === "outra" || situacao === "atrasada") return false;
    const versao = corpo.versao;
    if (versao !== null && versao !== undefined && versao !== this.versaoAtual) return false;
    return this.medidaNaConta(ativa, corpo);
  }

  /** As janelas que uma sessão mediu entram na conta `id` (a em uso, ou a de uma trilha). */
  medidaNaConta(id: string, corpo: Record<string, unknown>): boolean {
    const t = this.agora();
    const janelas: Janela[] = [];
    for (const j of Array.isArray(corpo.janelas) ? corpo.janelas : []) {
      const tipo = (j as Record<string, unknown>)?.tipo;
      const pct = (j as Record<string, unknown>)?.pct;
      if (janelaDaConta(tipo) && typeof pct === "number" && Number.isFinite(pct)) {
        janelas.push({ tipo, pct: Math.round(pct * 10) / 10, resetEm: isoParaEpoch((j as Record<string, unknown>).resetEm) });
      }
    }
    const c = this.estado.contas[id];
    if (!janelas.length || !c) return false;
    const antigas = new Map(c.janelas.map((j) => [j.tipo, j]));
    for (const j of janelas) antigas.set(j.tipo, j);
    Object.assign(c, { janelas: [...antigas.values()], lidoEm: t, fonte: "sessao", erro: null });
    this.ultimaLeitura[id] = t;
    return true;
  }

  /**
   * Uma sessão parou porque a conta em uso não roda o modelo dela sem créditos de uso (o Fable 5.1 numa conta Team, 22/10/2026).
   * Não marca a janela como cheia (para quem usa outro modelo a conta segue boa): marca a conta fora da escolha deste
   * computador por 6 horas e põe a sessão na fila, como no limite. Devolve a versão e se a troca já tinha acontecido.
   */
  modeloDaSessao(corpo: Record<string, unknown>): RespostaDoLimite & { modelo: string } {
    const sessao = String(corpo.sessao ?? "").slice(0, 80);
    const modelo = String(corpo.modelo ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 60) || "?";
    const ativa = this.ativaAtual;
    // a sessão roda num login de fora: trocar a em uso não a ajuda, e a conta em uso não fica marcada sem o modelo
    const situacao = this.contaDaSessao(corpo);
    if (situacao === "outra") return { ok: true, trocou: false, versao: this.versaoAtual, anotado: false, modelo, outraConta: true };
    if (situacao === "atrasada") return { ...this.limiteAtrasada(corpo, sessao, modelo), modelo };
    this.enfileirar(corpo, sessao);
    const v = corpo.versao;
    if (typeof v === "number" && Number.isInteger(v) && v < this.versaoAtual) {
      return { ok: true, trocou: true, versao: this.versaoAtual, anotado: false, modelo };
    }
    if (ativa && this.estado.contas[ativa]) {
      (this.estado.semModelo ??= {})[ativa] = { modelo, ate: this.agora() + SEM_MODELO_S };
      this.evento("limite", `Uma sessão parou: ${this.estado.contas[ativa]!.email} não roda o ${modelo} sem créditos de uso.`, {
        conta: ativa,
        sessao,
        modelo,
      });
    }
    return { ok: true, trocou: false, versao: this.versaoAtual, anotado: true, modelo };
  }

  /** Uma sessão bateu o limite. Devolve a versão do momento e se a troca já tinha acontecido. */
  limiteDaSessao(corpo: Record<string, unknown>): RespostaDoLimite {
    const sessao = String(corpo.sessao ?? "").slice(0, 80);
    const ativa = this.ativaAtual;
    // o limite é de um login de fora: a em uso não fica cheia, a sessão não entra na fila (trocar não a faria voltar)
    const situacao = this.contaDaSessao(corpo);
    if (situacao === "outra") return { ok: true, trocou: false, versao: this.versaoAtual, anotado: false, outraConta: true };
    if (situacao === "atrasada") return this.limiteAtrasada(corpo, sessao, null);
    const item = this.enfileirar(corpo, sessao);
    const v = corpo.versao;
    if (typeof v === "number" && Number.isInteger(v) && v < this.versaoAtual) {
      // A troca já aconteceu depois que a sessão mandou o pedido: o limite foi da conta que saiu.
      return { ok: true, trocou: true, versao: this.versaoAtual, anotado: false };
    }
    if (ativa && this.estado.contas[ativa]) {
      const c = this.estado.contas[ativa]!;
      this.encherCinco(c);
      // sem conta livre para trocar, a sessão sem tela volta quando a própria conta volta (o reset das janelas cheias)
      const volta = voltaDaConta(c);
      if (item && volta !== null) item.voltaEm = volta;
      this.evento("limite", `Uma sessão bateu o limite em ${c.email}.`, { conta: ativa, sessao });
    }
    return { ok: true, trocou: false, versao: this.versaoAtual, anotado: true };
  }

  /**
   * Limite (ou modelo recusado) de uma sessão que ainda está noutra conta deste computador depois da troca. Relato do
   * Paulo (29/10/2026): sessões com turnos longos seguiram na conta que saiu por 7 a 11 minutos, até ela bater 100%, e
   * pararam sem voltar, porque a 0.10.3 só reconhecia a conta que saiu nos 2 primeiros minutos e tratava o resto como
   * login de fora. A conta dela fica anotada (cheia, ou sem o modelo), a sessão entra na fila e o mod a manda continuar
   * depois de dar tempo de ela reler o login. Voltou e bateu de novo na mesma conta duas vezes: ela não está pegando a
   * troca (processo que sobrou de um editor fechado, login próprio numa dessas contas), e o mod diz isso em vez de insistir.
   */
  private limiteAtrasada(corpo: Record<string, unknown>, sessao: string, modelo: string | null): RespostaDoLimite {
    const t = this.agora();
    const id = this.contaDeOutraSessao(corpo)!;
    const c = this.estado.contas[id]!;
    const emUso = this.ativaAtual ? (this.estado.contas[this.ativaAtual]?.email ?? null) : null;
    if (modelo === null) this.encherCinco(c);
    else (this.estado.semModelo ??= {})[id] = { modelo, ate: t + SEM_MODELO_S };
    const antes = sessao ? this.atrasadas.get(sessao) : undefined;
    const mesma = !!antes && antes.conta === id && antes.versao === this.versaoAtual && t - antes.em < ATRASADA_VALE_S;
    const vezes = mesma ? antes!.vezes + 1 : 1;
    const parou = modelo === null ? "bateu o limite" : `não roda o ${modelo} sem créditos de uso`;
    if (sessao) {
      if (this.atrasadas.size > 200) this.atrasadas.clear();
      this.atrasadas.set(sessao, { conta: id, versao: this.versaoAtual, vezes, em: t });
    }
    // depois de não pegar, o próximo limite da mesma sessão nessa conta também não pega: não volta a insistir
    if (vezes > ATRASADA_ESPERA_S.length) {
      if (vezes === ATRASADA_ESPERA_S.length + 1) {
        this.evento(
          "aviso",
          `A sessão ${sessao.slice(0, 8)} continua em ${c.email}, que ${parou}, e não pegou a troca para ${emUso ?? "a conta em uso"}: feche e abra essa sessão.`,
          { conta: id, sessao },
        );
      }
      return { ok: true, trocou: false, versao: this.versaoAtual, anotado: false, outraConta: true, naoPegou: c.email };
    }
    this.enfileirar(corpo, sessao);
    this.evento("limite", `Uma sessão que ainda estava em ${c.email} ${parou}; a conta em uso já é ${emUso ?? "outra"} e ela volta nessa.`, {
      conta: id,
      sessao,
    });
    return { ok: true, trocou: true, versao: this.versaoAtual, anotado: false, aguardarS: ATRASADA_ESPERA_S[vezes - 1] };
  }

  enfileirar(corpo: Record<string, unknown>, sessao: string, trilha?: TrilhaLocal): ItemFila | null {
    if (!sessao) return null;
    const ja = this.estado.fila.find((f) => f.sessao === sessao && f.estado === "aguardando");
    if (ja) return ja;
    const rotina = rotinaValida(corpo.rotina);
    const item: ItemFila = {
      sessao,
      cwd: String(corpo.cwd ?? "").slice(0, 500),
      tipo: corpo.tipo === "headless" ? "headless" : "interativa",
      em: this.agora(),
      estado: "aguardando",
      conta: trilha ? trilha.conta : this.ativaAtual,
      ...(rotina ? { rotina } : {}),
      ...(trilha ? { trilha: trilha.empresa } : {}),
    };
    this.estado.fila.unshift(item);
    this.estado.fila.splice(50);
    return item;
  }

  /** O limite de uma sessão é a prova de que a janela de 5 horas da conta encheu. */
  encherCinco(c: ContaLocal): void {
    const mapa = new Map(c.janelas.map((j) => [j.tipo, j]));
    const cinco = mapa.get("five_hour") ?? { tipo: "five_hour" as const, pct: null, resetEm: null };
    mapa.set("five_hour", { ...cinco, pct: 100 });
    c.janelas = [...mapa.values()];
    c.lidoEm = this.agora();
  }

  // ------------------------------------------------------------------------------------------------ pastas

  /** As pastas de conta que existem neste computador, na lista ou não. */
  pastasNoDisco(): string[] {
    try {
      return fs.readdirSync(this.pastaBase()).sort().map((nome) => path.join(this.pastaBase(), nome));
    } catch {
      return [];
    }
  }

  /** Pasta de conta que ninguém acompanha: login terminado sem ninguém olhando, ou login largado. */
  async arrumarPastas(acompanhadas: Set<string>): Promise<void> {
    if (!fs.existsSync(this.pastaBase())) return;
    // provedor: os dois (pasta de qualquer conta conhecida não é sobra; cada Trocador só limpa a pasta base dele)
    const usadas = new Set(Object.values(this.estado.contas).map((c) => c.pasta));
    for (const nome of fs.readdirSync(this.pastaBase()).sort()) {
      const pasta = path.join(this.pastaBase(), nome);
      if (usadas.has(pasta) || acompanhadas.has(pasta)) continue;
      let st: fs.Stats;
      try {
        st = fs.statSync(pasta);
      } catch {
        continue;
      }
      if (!st.isDirectory()) continue;
      // um login à espera de se conferir (0.33.3): aqui não se sabe que conta foi pedida, nem se o login é só deste computador
      if (fs.existsSync(path.join(pasta, LOGIN_A_CONFERIR))) continue;
      let blob: Blob | null;
      try {
        blob = await lerPasta(this.cred, pasta);
      } catch {
        continue; // não respondeu: pode haver um login lá, e a volta seguinte olha de novo (0.33.2)
      }
      if (!blob) {
        // login terminado de uma conta que não está na lista (o estado estragou e a credencial também): a pasta fica,
        // é a única pista dela neste computador. Pasta de login largado (nunca terminou) segue saindo depois de 1 hora.
        const sem = this.perfilDaPasta(pasta);
        if (sem && !this.contaDoPerfil(sem)) {
          if (!this.pastasSemLogin.has(pasta)) {
            this.pastasSemLogin.add(pasta);
            this.evento("erro", `Achei a pasta de ${sem.email ?? "uma conta"} sem o login dela (${nome}): entre de novo nessa conta para ela voltar.`, { pasta: nome });
          }
          continue;
        }
        if (this.relogio.agoraMs() - st.mtimeMs > 3600_000) {
          if (this.sombra) this.log.faria(`apagar a pasta largada ${pasta}`);
          else fs.rmSync(pasta, { recursive: true, force: true });
        }
        continue;
      }
      // sem resposta do perfil (token vencido depois de horas parado, rede fora), quem é a conta sai do .claude.json da
      // pasta, que o próprio assistente grava no login: sem isso, a conta perdida do estado não voltava nunca
      const perfil = (await this.identidade(blob)) ?? this.perfilDaPasta(pasta);
      if (!perfil) continue;
      const existente = this.contaDoPerfil(perfil);
      if (!existente) {
        const id = this.registrar(perfil, pasta, blob, nome);
        this.evento("conexao", `${perfil.email} (${perfil.org ?? "sem organização"}) conectada.`, { conta: id });
        this.ganchos.aoConectar?.(id);
        continue;
      }
      const c = this.estado.contas[existente]!;
      if (c.pasta === pasta) continue; // entrou na lista enquanto esta volta perguntava de quem ela é
      let naPasta: Blob | null;
      try {
        naPasta = await lerPasta(this.cred, c.pasta);
      } catch {
        continue; // sem saber o que a lista guarda, nenhuma das duas pastas sai (0.33.2; a que pede login também, 0.33.3)
      }
      const daLista = c.precisaLogin ? null : naPasta;
      // a achada tem um login emitido depois (a conta que chegou do cofre e não se leu, um login que ninguém acompanhou)
      const maisNova = !c.proprio && this.temRenovP(blob) && maisNovo(blob, daLista, this.provedor) > FOLGA_COPIA_S;
      if (
        existente !== this.ativaAtual &&
        !this.trilhaDe(existente) &&
        // a pasta que a lista guarda ficou sem login (pedia para entrar de novo, ou a lista voltou de uma cópia de antes
        // de um login refeito noutra pasta): a pasta achada, com login, passa a ser a dela, em vez de ir embora
        (!daLista || maisNova)
      ) {
        if (this.sombra) {
          this.log.faria(`trocar a pasta de ${c.email} pela do login novo`);
          continue;
        }
        // o que sai vence depois do que entra: a conta pedia login, mas nada aqui prova que ele não vale (0.33.3)
        const saiMaisNovo = this.temRenovP(naPasta) && maisNovo(naPasta, blob, this.provedor) > FOLGA_COPIA_S;
        if (saiMaisNovo && !this.guardarCopiaDaPrincipal(naPasta!)) continue;
        await this.cred.apagar(c.pasta);
        Object.assign(c, { pasta, precisaLogin: false, erro: null });
        this.evento("conexao", `${perfil.email} entrou de novo.`, { conta: existente });
      } else if (this.sombra) {
        this.log.faria(`apagar a pasta repetida ${pasta}`);
      } else {
        // a conta está em uso, e o que vale é o login das sessões; o da pasta repetida, se for mais novo, fica numa cópia à parte
        if (maisNova && !this.guardarCopiaDaPrincipal(blob)) continue;
        await this.cred.apagar(pasta);
        fs.rmSync(pasta, { recursive: true, force: true });
      }
    }
  }

  // ------------------------------------------------------------------------------------------------ histórico

  registrarHistorico(t: number): void {
    const hist = this.estado.historico;
    for (const id of Object.keys(hist)) if (!this.estado.contas[id]) delete hist[id];
    // provedor: os dois (o histórico de uso é de cada conta)
    for (const [id, c] of Object.entries(this.estado.contas)) {
      const pontos = (hist[id] ??= []);
      if (pontos.length && t - pontos[pontos.length - 1]!.t < HISTORICO_PASSO_S) continue;
      if (!c.lidoEm || t - c.lidoEm > LEITURA_VALIDA_S) continue;
      // 0.31.0: com a conta em outro computador, a leitura daqui parou no tempo. Repetida a cada 5 min (e virando 0 depois
      // da renovação), ela subia à nuvem quando a conta voltava para cá e se misturava à leitura verdadeira de quem a
      // usava (99, 0, 99, 0). Agora cada leitura daqui vale um ponto só, na hora em que foi feita.
      // A do agy parada só ganha leitura de verdade em uso: aqui, a hora dela anda sozinha (lerUsoEstacionadaAgy).
      const emUso = id === this.estado.ativa || id === this.estado.ativaAgy || !!this.trilhaDe(id);
      const emOutro = !emUso && !!this.deFora?.(c.contaId)?.com;
      if (emOutro && provedorDe(c) === "agy") continue;
      if (emOutro && pontos.length && c.lidoEm <= pontos[pontos.length - 1]!.t) continue;
      const em = emOutro ? c.lidoEm : t;
      const janela = (tipo: TipoJanela) => {
        const j = c.janelas.find((x) => x.tipo === tipo);
        if (!j || j.pct === null) return null;
        return j.resetEm && j.resetEm <= em ? 0 : j.pct;
      };
      pontos.push({ t: em, p5: janela("five_hour"), p7: janela("seven_day") });
      while (pontos.length && t - pontos[0]!.t > HISTORICO_JANELA_S) pontos.shift();
    }
  }

  ritmo(t: number): { pctPorHora: number | null; estimativaTrocaEm: number | null } {
    const vazio = { pctPorHora: null, estimativaTrocaEm: null };
    const ativa = this.ativaAtual;
    if (!ativa || !this.estado.contas[ativa]) return vazio;
    let pontos: [number, number][] = (this.estado.historico[ativa] ?? [])
      .filter((x) => x.p5 !== null && t - x.t <= RITMO_JANELA_S)
      .map((x) => [x.t, x.p5!]);
    const c = this.estado.contas[ativa]!;
    const atual = c.janelas.find((j) => j.tipo === "five_hour");
    if (atual && atual.pct !== null && c.lidoEm && (!pontos.length || c.lidoEm > pontos[pontos.length - 1]![0])) {
      pontos.push([c.lidoEm, atual.pct]);
    }
    // depois de um reset o % cai: conta só o trecho desde a última queda
    for (let i = pontos.length - 1; i > 0; i--) {
      if (pontos[i]![1] < pontos[i - 1]![1] - 1) {
        pontos = pontos.slice(i);
        break;
      }
    }
    if (pontos.length < 2 || pontos[pontos.length - 1]![0] - pontos[0]![0] < 600) return vazio;
    const ultimo = pontos[pontos.length - 1]!;
    const horas = (ultimo[0] - pontos[0]![0]) / 3600;
    const porHora = Math.max(0, (ultimo[1] - pontos[0]![1]) / horas);
    const falta = gatilhoDeTroca(this.estado) - ultimo[1];
    const estimativa = porHora > 0.1 && falta > 0 ? Math.floor(ultimo[0] + (falta / porHora) * 3600) : null;
    return { pctPorHora: Math.round(porHora * 10) / 10, estimativaTrocaEm: estimativa };
  }

  // ------------------------------------------------------------------------------------------------ visão pública

  /** O que a ponte, a CLI e o mod mostram. Nada de segredo. */
  publico(extra: Record<string, unknown> = {}): Record<string, unknown> {
    const t = this.agora();
    const ordem: Record<string, number> = { ativa: 0, proxima: 1, livre: 2, sem_leitura: 3, esgotada: 4, pausada: 5, precisa_login: 6 };
    // provedor: os dois (a lista pública mostra todas, cada uma com o provedor e o estado pela vista dele)
    const contas = Object.values(this.estado.contas)
      .map((local) => {
        // 0.25.1: a conta do Claude que está com outro computador mostra a leitura que a nuvem tem dela, quando é mais
        // nova que a daqui (quem lê é quem a tem). Nunca a em uso daqui nem a de uma trilha daqui. Só nesta cópia.
        // Sem outro computador com ela, só uma leitura da nuvem bem mais nova (a nuvem grava a hora em que o relato
        // chega, e este computador reenvia a própria leitura por até LEITURA_VALIDA_S): senão a leitura que ele mesmo
        // fez sairia marcada como da nuvem.
        const fora = provedorDe(local) === "claude" && local.id !== this.estado.ativa && !this.trilhaDe(local.id) ? (this.deFora?.(local.contaId) ?? null) : null;
        const diferenca = fora ? fora.lidoEm - (local.lidoEm ?? 0) : 0;
        const usar = fora !== null && diferenca > 0 && (fora.com !== null || diferenca > LEITURA_VALIDA_S);
        const c: ContaLocal = usar ? { ...local, janelas: fora.janelas.map(({ tipo, pct, resetEm }) => ({ tipo, pct, resetEm })), lidoEm: fora.lidoEm, fonte: fora.janelas[0]!.fonte } : local;
        const vista = vistaDoProvedor(this.estado, provedorDe(c));
        return {
          id: c.id,
          contaId: c.contaId,
          email: c.email,
          org: c.org,
          plano: c.plano,
          tier: c.tier,
          // 0.25.0: o estado de cada conta pela vista do provedor dela (a do agy em uso aparece como em uso)
          estado: estadoDaConta(usar ? { ...vista, contas: { ...vista.contas, [c.id]: c } } : vista, c.id, t),
          provedor: provedorDe(c),
          pausada: c.pausada,
          janelas: c.janelas.map((j) => ({ ...j, rotulo: ROTULOS[j.tipo] ?? j.tipo })),
          lidoEm: c.lidoEm,
          fonte: c.fonte,
          tokenExpiraEm: c.tokenExpiraEm,
          // conta com outro computador: o erro guardado é da última leitura feita aqui, antes de ela ir para lá, e ao lado
          // do número novo da nuvem fazia a conta parecer com defeito (22/12/2026). O pedido de login continua aparecendo.
          erro: usar && fora.com !== null && !c.precisaLogin ? null : c.erro,
          conectadaEm: c.conectadaEm,
          ...(usar ? { daNuvem: true, emUsoNo: fora.com } : {}),
        };
      })
      .sort((a, b) => (ordem[a.estado] ?? 9) - (ordem[b.estado] ?? 9) || a.email.localeCompare(b.email));
    return {
      agora: t,
      auto: this.estado.config.auto,
      limiares: { aviso: this.estado.config.aviso, troca: this.estado.config.troca },
      modo: this.estado.config.modo,
      rodizio: this.estado.config.rodizio,
      proximoRodizioEm: this.estado.proximoRodizioEm,
      retomarHeadless: this.estado.config.retomarHeadless,
      ativa: this.ativaAtual,
      proxima: this.proximaAtual,
      versao: this.versaoAtual,
      ritmo: this.ritmo(t),
      contas,
      eventos: this.estado.eventos.slice(0, 50).map(({ em, tipo, texto }) => ({ em, tipo, texto })),
      fila: this.estado.fila.slice(0, 50).map((f) => ({ ...f, cwd: path.basename(f.cwd.replace(/[\\/]+$/, "")) })),
      ...extra,
    };
  }
}
