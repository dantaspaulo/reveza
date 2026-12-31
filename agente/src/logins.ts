// Conectar conta pelo login oficial, numa pasta própria (~/.reveza/contas/<id> vira o CLAUDE_CONFIG_DIR dela).
// O login só vale se a conta que voltou é a pedida: o navegador já logado em outra conta autorizaria a errada.

import * as fs from "node:fs";
import { randomBytes } from "node:crypto";
import * as path from "node:path";
import type { Abertura } from "./abrir-login.js";
import type { Perfil } from "./anthropic.js";
import type { Cli } from "./claudecli.js";
import { CodigoDoLogin } from "./codigo-do-login.js";
import { t } from "./i18n.js";
import { enderecoDoLogin } from "./navegador.js";
import { expiraEmDe, hashToken, oauth, type Blob } from "./credenciais/blob.js";
import { lerPasta, type Credenciais } from "./credenciais/tipos.js";
import { maisNovo } from "./prazo-do-login.js";
import { loginRespondeu } from "./recusa.js";
import { LOGIN_A_CONFERIR, LOGIN_MORTO, PEDIR_LOGIN_APOS_S, RECUO_RENOVAR_S, type Trocador } from "./troca.js";
import { apagarSemErro, gravarJson, lerJson } from "./util/arquivos.js";
import type { Processo } from "./util/executor.js";
import { noPrazo } from "./util/prazo.js";
import type { Relogio } from "./util/tempo.js";

export type EstadoLogin = "aguardando" | "ok" | "erro";

export interface Login {
  id: string;
  email: string | null;
  /** A conta da nuvem que se pediu (Entrar de novo), quando o pedido a disse. */
  contaId: string | null;
  estado: EstadoLogin;
  /** O endereço para outro aparelho (o da página do código). O deste computador o agente nunca guarda. */
  url: string | null;
  /** Onde o login abriu neste computador (abrir-login.js), quando abriu. */
  janela: Abertura | null;
  mensagem: string;
  iniciadaEm: number;
  conta: string | null;
  pasta: string;
  /** A chave e os códigos colados deste login (0.34.5). */
  codigo: CodigoDoLogin;
  /** As últimas linhas dele, já sem o código colado. */
  saida: string[];
  /** Quantas linhas o login já escreveu (a `saida` guarda só as últimas): a resposta ao código são as que vêm depois. */
  vistas: number;
  proc: Processo;
  /** Resolve quando o login terminou e foi conferido. */
  concluido: Promise<void>;
  /** O Entrar só deste computador (0.28.0): a conta da nuvem pedida. null = o login comum de sempre. */
  proprio: PedidoProprio | null;
  cancelado?: boolean;
  /** Acabou e não se conferiu na hora (0.33.3): quando entrar, pode já não ser o login mais novo da conta. */
  esperou?: boolean;
  /** O agente parou no meio dele, e quem religou não sabe se o programa do login ainda espera a pessoa no navegador. */
  interrompido?: boolean;
  /** O acesso venceu na espera: quando tentar renovar de novo, e desde quando a renovação não pega. */
  renovarEm?: number;
  tropecoDesde?: number;
  /** O login próprio que espera a conta sair da mão deste computador: desde quando. */
  ocupadaDesde?: number;
}

/** Por que a conta local não pode passar ao login próprio agora. `passageiro`: a posse curta ou a saída dela, que acabam sozinhas. */
export interface Bloqueio {
  motivo: string;
  passageiro: boolean;
}

/** O pedido de login próprio (0.28.0): a conta da nuvem e quem diz se a conta local pode passar a ele agora. */
export interface PedidoProprio {
  contaId: string;
  /** A organização da conta, que a nuvem pôs no pedido: o login que volta de outra é descartado (null = não confere). */
  organizacaoId: string | null;
  /** Por que a conta local não pode virar login próprio agora (null = pode). Conferido de novo no fim do login. */
  bloqueio: (id: string) => Bloqueio | null;
}

/** O programa do login espera a pessoa entrar por este tempo, e não mais. */
const LOGIN_ATE_S = 15 * 60;
/** Um login à espera não se confere em mais tempo (acordado) que isto: os outros seguem, e este só volta quando ele acabar. */
export const CONFERIR_PRESO_S = 600;
/** Uma anotação que não abre por este tempo vira um aviso, uma vez. */
export const ILEGIVEL_AVISO_S = 300;

/**
 * O pedido de um login (0.33.3), anotado na pasta dele (`LOGIN_A_CONFERIR`) do começo até ele entrar ou sair: o agente pode parar no meio, ou religar
 * antes de o cofre de senhas responder, e sem isto ninguém saberia que conta foi pedida, nem que o login é só deste computador.
 */
interface PedidoAnotado {
  id: string;
  email: string | null;
  /** A conta da nuvem que se pediu, quando o pedido a disse. */
  contaId: string | null;
  iniciadaEm: number;
  /** O programa do login já tinha acabado? Se não, quem religa espera os 15 min dele antes de dizer que não terminou. */
  acabou: boolean;
  cancelado: boolean;
  proprio: { contaId: string; organizacaoId: string | null } | null;
}

/** O que está na anotação, conferido: um pedido pela metade poria a conta errada no rodízio, ou um login só daqui no cofre comum. */
function pedidoAnotado(v: unknown): PedidoAnotado | null {
  if (!v || typeof v !== "object") return null;
  const { id, email = null, contaId: pedida = null, iniciadaEm, acabou, cancelado, proprio = null } = v as Partial<Record<keyof PedidoAnotado, unknown>>;
  if (typeof id !== "string" || !ID_VALIDO.test(id) || typeof iniciadaEm !== "number") return null;
  if (email !== null && !(typeof email === "string" && email.length <= 254 && EMAIL_VALIDO.test(email))) return null;
  if (pedida !== null && !(typeof pedida === "string" && ID_VALIDO.test(pedida))) return null;
  const pedido = { id, email, contaId: pedida, iniciadaEm, acabou: acabou !== false, cancelado: cancelado === true };
  if (proprio === null) return { ...pedido, proprio };
  const { contaId, organizacaoId = null } = proprio as Record<string, unknown>;
  if (typeof contaId !== "string" || !ID_VALIDO.test(contaId)) return null;
  if (organizacaoId !== null && !(typeof organizacaoId === "string" && ID_VALIDO.test(organizacaoId))) return null;
  return { ...pedido, proprio: { contaId, organizacaoId } };
}

const textoDoCofreMudo = (email: string | null) =>
  t(
    `O cofre de senhas deste computador não respondeu, e ainda não sei se o login${email ? ` de ${email}` : ""} terminou. Não precisa entrar de novo: ` +
      "guardei tudo e confiro sozinho a cada minuto. Se ele tiver dado certo, a conta aparece.",
    `This computer's password vault did not respond, and I do not know yet whether the sign-in${email ? ` of ${email}` : ""} finished. No need to sign in again: ` +
      "I kept everything and check on my own every minute. If it worked, the account shows up.",
  );

const textoDoInterrompido = (email: string | null) =>
  t(
    `O Reveza religou no meio do login${email ? ` de ${email}` : ""}. Se você já tinha entrado, a conta aparece sozinha em alguns minutos; se não, entre de novo.`,
    `Reveza restarted in the middle of the sign-in${email ? ` of ${email}` : ""}. If you had already signed in, the account shows up on its own in a few minutes; if not, sign in again.`,
  );

type Impede = "mudo" | "vazio" | "antigo" | "cancelado";

/** O processo de um login que acabou antes de o agente religar. */
export const PROCESSO_ACABADO: Processo = { vivo: false, escrever: () => false, aoLinha: () => undefined, aoFim: () => undefined, terminar: () => undefined };

/**
 * O código de verificação que o login manda por e-mail (só números) vai na página do login, no navegador; aqui vai o
 * código comprido que a página mostra no fim. O Claude Code 2.1.332 responde ao do e-mail "That looks like a
 * verification code" e segue esperando: no painel, parecia que nada acontecia (30/11/2026).
 */
export function pareceCodigoDoEmail(codigo: string): boolean {
  return /^\d{4,10}$/.test(codigo.replace(/[\s-]/g, ""));
}

/** O código veio cifrado e não abriu: a chave é de outro login, ou o agente religou e o login acabou com ele. */
export function semAbrir(proc: Processo): { ok: false; erro: string } {
  return {
    ok: false,
    erro: proc.vivo
      ? t("não consegui abrir o código que o painel mandou; peça o login outra vez", "I could not open the code the panel sent: request the sign-in again")
      : t("o login já terminou", "the sign-in has already finished"),
  };
}

/** Uma linha do login para mostrar: sem o "Paste code here if prompted >" que vem antes. */
function linhaDoLogin(l: string): string {
  return l.replace(/^.*?if prompted\s*>\s*/i, "").trim();
}

// Só letras, números e . _ % + - (começando por letra ou número): um hífen na frente viraria opção na linha de comando
// do login, e nenhum caractere especial de shell chega ao programa, nem no Windows (auditoria de 11/10/2026).
export const EMAIL_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

/** Os números de conta, de organização e de login. */
export const ID_VALIDO = /^[\w-]{1,64}$/;

/**
 * O que dizer a quem conecta, com o endereço na mão, conforme o login abriu (ou não) neste computador. No computador,
 * entrar na conta basta: o retorno é pelo localhost e o login termina sozinho. O endereço mostrado é o de outro
 * aparelho (a página mostra um código, colado aqui); numa janela anônima não há conta aberta para entrar na errada
 * (vários perfis do Chrome, 12/10/2026).
 */
export const TEXTO_DO_LOGIN =
  "Abra o endereço do login (de preferência numa janela anônima, para não entrar com a conta que já está aberta no navegador), entre na conta e cole aqui o código que a página mostrar.";

const TEXTO_DO_LOGIN_EN =
  "Open the sign-in address (preferably in a private window, so you do not use the account already open in the browser), sign in to the account and paste the code the page shows here.";

export function textoDoLogin(janela: Abertura | null): string {
  const base = t(TEXTO_DO_LOGIN, TEXTO_DO_LOGIN_EN);
  if (!janela) return base;
  if (!janela.aberto) return t(`Não consegui abrir o navegador neste computador. ${TEXTO_DO_LOGIN}`, `I could not open the browser on this computer. ${TEXTO_DO_LOGIN_EN}`);
  const onde = janela.privado
    ? t(`numa janela anônima${janela.navegador ? ` do ${janela.navegador}` : ""}`, `in a private window${janela.navegador ? ` of ${janela.navegador}` : ""}`)
    : t("no navegador", "in the browser");
  return t(
    `Abri o login ${onde} neste computador: entre na conta e pronto, o login termina sozinho. ` +
      "Em outro aparelho? Abra o endereço, entre na conta e cole aqui o código que a página mostrar.",
    `I opened the sign-in ${onde} on this computer: sign in to the account and that's it: the sign-in finishes on its own. ` +
      "On another device? Open the address, sign in to the account and paste the code the page shows here.",
  );
}

/** O aviso que o abrir-login.js deixa na pasta: só os três campos, conferidos. */
export function lerAbertura(arquivo: string): Abertura | null {
  try {
    const a = JSON.parse(fs.readFileSync(arquivo, "utf8")) as Record<string, unknown>;
    if (typeof a.aberto !== "boolean" || typeof a.privado !== "boolean") return null;
    const navegador = typeof a.navegador === "string" && /^[A-Za-z ]{1,40}$/.test(a.navegador) ? a.navegador : null;
    return { aberto: a.aberto, navegador, privado: a.privado };
  } catch {
    return null;
  }
}

export class Logins {
  mapa = new Map<string, Login>();
  /** Os que acabaram e ainda não se conferiram, pela pasta (0.33.3). */
  private aConferir = new Map<string, Login>();
  /** Anotações que não abrem, e desde quando (infinito: já se avisou). */
  private ilegiveis = new Map<string, number>();
  /** As pastas de um login que começou, ou que está sendo conferido: até `finalizar` acabar, só ele mexe nelas. */
  private comDono = new Set<string>();
  private conferindo = false;

  constructor(
    private trocador: Trocador,
    private cred: Credenciais,
    private cli: Cli,
    private relogio: Relogio,
    private aoTerminar: (login: Login, id: string | null) => Promise<void>,
    /** Por que a conta local não pode virar login próprio agora: para o pedido anotado, que volta do disco sem isso. */
    private bloqueioProprio: (id: string) => Bloqueio | null,
  ) {}

  /** Pastas com login em andamento, ou à espera de se conferir: a arrumação de pastas não mexe nelas (nem na anotada). */
  pastas(): Set<string> {
    return new Set([...this.comDono, ...this.aConferir.keys()]);
  }

  /** `finalizar`, com a pasta só dele até acabar (0.33.3: o login cancelado ficava sem dono antes de ser conferido). */
  private async comPasta(login: Login): Promise<void> {
    this.comDono.add(login.pasta);
    try {
      await this.finalizar(login);
    } finally {
      this.comDono.delete(login.pasta);
    }
  }

  /** Os pedidos que ficaram anotados quando o agente parou. O que não abre fica onde está: sem ele, não se sabe o que foi pedido. */
  private lerAnotados(): void {
    for (const pasta of this.trocador.pastasNoDisco()) {
      const arquivo = path.join(pasta, LOGIN_A_CONFERIR);
      if (this.aConferir.has(pasta) || this.comDono.has(pasta) || !fs.existsSync(arquivo)) continue;
      const p = pedidoAnotado(lerJson(arquivo));
      if (!p) {
        const agora = this.relogio.agora();
        const desde = this.ilegiveis.get(pasta) ?? agora;
        const avisar = agora - desde >= ILEGIVEL_AVISO_S;
        this.ilegiveis.set(pasta, avisar ? Infinity : desde);
        if (avisar) this.trocador.evento("erro", `Um login feito neste computador não se conferiu, e o pedido dele não abre (${path.basename(pasta)}): entre de novo nessa conta.`, {});
        continue;
      }
      this.ilegiveis.delete(pasta);
      const daqui = this.mapa.get(p.id);
      const mensagem = p.cancelado ? t("Cancelado.", "Canceled.") : p.acabou || daqui ? textoDoCofreMudo(p.email) : textoDoInterrompido(p.email);
      if (daqui?.pasta === pasta) {
        // acabou aqui mesmo e o fim dele tropeçou no meio: repete, em vez de ficar calado
        if (daqui.estado === "aguardando") Object.assign(daqui, { estado: "erro", mensagem });
        daqui.esperou = true;
        this.aConferir.set(pasta, daqui);
        continue;
      }
      const login: Login = {
        id: p.id,
        email: p.email,
        contaId: p.contaId,
        estado: "erro",
        url: null,
        janela: null,
        mensagem,
        iniciadaEm: p.iniciadaEm,
        conta: null,
        pasta,
        codigo: new CodigoDoLogin(p.id),
        saida: [],
        vistas: 0,
        proc: PROCESSO_ACABADO,
        concluido: Promise.resolve(),
        proprio: p.proprio && { ...p.proprio, bloqueio: this.bloqueioProprio },
        cancelado: p.cancelado,
        esperou: true,
        interrompido: !p.acabou,
      };
      this.mapa.set(p.id, login);
      this.aConferir.set(pasta, login);
    }
  }

  /**
   * O login acabou e não deu para conferir agora. Silêncio não é pasta vazia: nada é apagado, e `conferirDeNovo` repete o
   * fim do login. A arrumação das pastas não serve para isto: ela não sabe que conta foi pedida, e poria a errada no rodízio,
   * ou um login só deste computador no cofre comum.
   */
  private adiar(login: Login, mensagem: string): void {
    if (this.aConferir.has(login.pasta)) return;
    this.aConferir.set(login.pasta, login);
    login.esperou = true;
    this.anotar(login);
    if (login.cancelado) return;
    login.estado = "erro";
    login.mensagem = mensagem;
    this.trocador.evento("aviso", mensagem, { login: login.id });
  }

  private anotar({ id, email, contaId, iniciadaEm, proc, proprio, pasta, cancelado = false }: Login): void {
    const pedido: PedidoAnotado = { id, email, contaId, iniciadaEm, acabou: !proc.vivo, cancelado, proprio: proprio && { contaId: proprio.contaId, organizacaoId: proprio.organizacaoId } };
    try {
      gravarJson(path.join(pasta, LOGIN_A_CONFERIR), pedido);
    } catch {
      // sem disco para a anotação, vale a memória até o agente parar
    }
  }

  private conferido(login: Login): void {
    this.aConferir.delete(login.pasta);
    apagarSemErro(path.join(login.pasta, LOGIN_A_CONFERIR));
  }

  /** Confere de novo os logins que ficaram à espera. O ciclo chama a cada minuto, sem esperar por isto. */
  async conferirDeNovo(): Promise<void> {
    if (this.conferindo) return;
    this.conferindo = true;
    let erro: unknown = null;
    try {
      this.lerAnotados();
      for (const login of [...this.aConferir.values()]) {
        if (this.comDono.has(login.pasta)) continue; // a conferência de antes ainda não voltou
        const fim = () => `a conferência do login${login.email ? ` de ${login.email}` : ""} não terminou em ${CONFERIR_PRESO_S / 60} min; sigo com os outros`;
        await noPrazo(this.relogio, this.comPasta(login), CONFERIR_PRESO_S, fim).catch((e: unknown) => (erro ??= e));
      }
    } finally {
      this.conferindo = false;
    }
    if (erro) throw erro;
  }

  /** Há login à espera de se conferir? */
  esperando(): boolean {
    this.lerAnotados();
    return this.aConferir.size > 0;
  }

  /** Os logins que esperam por esta conta da nuvem (`id`: a dela aqui, se há): quem a remove cancela todos. */
  daConta(id: string | null, contaId: string): Login[] {
    this.lerAnotados();
    const c = id ? this.trocador.estado.contas[id] : null;
    const dela = (l: Login) => {
      if (l.contaId || l.proprio) return (l.proprio?.contaId ?? l.contaId) === contaId;
      const perfil = c && this.trocador.perfilDaPasta(l.pasta);
      return !!c && (perfil ? this.trocador.contaDoPerfil(perfil) === id : l.email === c.email?.toLowerCase());
    };
    return [...this.aConferir.values()].filter((l) => !l.cancelado && dela(l));
  }

  publico(): Record<string, unknown>[] {
    const t = this.relogio.agora();
    return [...this.mapa.values()]
      .filter((l) => t - l.iniciadaEm < 3600)
      .map(({ id, email, estado, url, janela, mensagem, iniciadaEm }) => ({ id, email, estado, url, janela, mensagem, iniciadaEm }));
  }

  /** `contaId`: a conta da nuvem que se pediu, quando quem pede sabe. */
  iniciar(email: string | null, proprio: PedidoProprio | null = null, contaId: string | null = null): Login {
    if (email !== null && !EMAIL_VALIDO.test(email)) throw new Error(t("e-mail inválido", "invalid email"));
    if (proprio && !email) throw new Error(t("o login próprio precisa do e-mail da conta", "the own sign-in needs the account email"));
    const id = randomBytes(16).toString("hex");
    const pasta = this.trocador.novaPasta();
    const proc = this.cli.login(pasta, email);
    const login: Login = {
      id,
      email: email ? email.toLowerCase() : null,
      contaId,
      estado: "aguardando",
      url: null,
      janela: null,
      mensagem: t("Abrindo o login oficial…", "Opening the official sign-in…"),
      iniciadaEm: this.relogio.agora(),
      conta: null,
      pasta,
      codigo: new CodigoDoLogin(id),
      saida: [],
      vistas: 0,
      proc,
      concluido: Promise.resolve(),
      proprio,
    };
    this.mapa.set(id, login);
    this.comDono.add(pasta);
    this.anotar(login);
    proc.aoLinha((linha) => {
      const limpa = login.codigo.limpar(linha); // antes do corte: meio código não se reconhece
      login.saida.push(limpa.slice(0, 300));
      login.saida.splice(0, Math.max(0, login.saida.length - 40));
      login.vistas++;
      // o primeiro endereço https da saída é o do login oficial para outro aparelho (o Claude Code 2.1.29x imprime "If
      // the browser didn't open, visit: https://claude.com/cai/oauth/authorize?..."); sem pontuação grudada no fim
      const m = /https:\/\/[^\s"'<>]+/.exec(limpa);
      if (m && !login.url) {
        const url = enderecoDoLogin(m[0].replace(/[).,;]+$/, ""));
        if (url) {
          login.url = url;
          this.abertura(login);
          login.mensagem = textoDoLogin(login.janela);
        }
      }
    });
    login.concluido = new Promise<void>((resolve) => {
      proc.aoFim(() => void this.comPasta(login).catch(() => undefined).finally(resolve));
    });
    void this.vigiar(login);
    this.trocador.evento("conexao", `Login iniciado${email ? ` para ${email}` : ""}.`, { login: id });
    return login;
  }

  /**
   * Onde o login abriu neste computador (o aviso do abrir-login.js na pasta). O Claude Code imprime o endereço e logo
   * depois chama o navegador: o aviso chega um instante depois do endereço. Devolve se já chegou.
   */
  abertura(login: Login): boolean {
    if (login.janela) return true;
    const a = lerAbertura(path.join(login.pasta, ".login-aberto"));
    if (!a) return false;
    login.janela = a;
    if (login.url && login.estado === "aguardando") login.mensagem = textoDoLogin(a);
    return true;
  }

  /**
   * Espera o endereço para outro aparelho e, logo depois dele, o aviso de onde o login abriu neste computador (até 3 s:
   * no Windows, ou com um Claude Code que não chama o BROWSER, o aviso não vem). Desiste em `limiteS`.
   */
  async aguardarEndereco(login: Login, limiteS = 15): Promise<void> {
    const ate = this.relogio.agoraMs() + limiteS * 1000;
    let comUrl: number | null = null;
    while (login.estado === "aguardando" && this.relogio.agoraMs() < ate) {
      if (login.url) {
        if (this.abertura(login)) return;
        comUrl ??= this.relogio.agoraMs();
        if (this.relogio.agoraMs() - comUrl >= 3000) return;
      }
      await this.relogio.dormir(250);
    }
  }

  /** O login pode terminar pedindo Enter: quando a credencial aparece, confirma e encerra. Desiste em 15 min. */
  private async vigiar(login: Login): Promise<void> {
    const limite = this.relogio.agora() + LOGIN_ATE_S;
    while (login.proc.vivo && login.estado === "aguardando") {
      this.abertura(login);
      if (this.relogio.agora() > limite) {
        login.proc.terminar();
        return;
      }
      if (await this.cred.ler(login.pasta)) {
        login.proc.escrever("\n");
        for (let i = 0; i < 20 && login.proc.vivo; i++) await this.relogio.dormir(500);
        if (login.proc.vivo) login.proc.terminar();
        return;
      }
      await this.relogio.dormir(2000);
    }
  }

  codigo(id: string, codigo: string): { ok: boolean; erro?: string } {
    const l = this.mapa.get(id);
    if (!l) return { ok: false, erro: t("login desconhecido", "unknown sign-in") };
    const c = l.codigo.abrir(codigo);
    if (c === null) return semAbrir(l.proc);
    if (!c || c.length > 4000) return { ok: false, erro: t("código vazio", "empty code") };
    if (/[\r\n\0]/.test(c)) return { ok: false, erro: t("o código é uma linha só", "the code must be a single line") };
    if (pareceCodigoDoEmail(c)) {
      return {
        ok: false,
        erro: t(
          "Esse é o código de verificação do e-mail: digite-o na página do login, no navegador, e clique em Autorizar. Aqui vai só o código comprido que a página mostra depois.",
          "That is the email verification code: enter it on the sign-in page, in the browser, and click Authorize. Only the long code the page shows afterwards goes here.",
        ),
      };
    }
    if (!l.proc.vivo || !l.proc.escrever(c + "\n")) return { ok: false, erro: t("o login já terminou", "the sign-in has already finished") };
    return { ok: true };
  }

  /**
   * O código e, em até `limiteS`, o que o login respondeu a ele: o fim do login (conectada, ou o motivo de não ter
   * terminado) ou a linha que ele escreveu. Sem isto, quem colou o código via só "enviado" e a recusa do Claude Code ficava
   * na saída do processo (30/11/2026). O código nunca volta na resposta: ele não chega à `saida`.
   */
  async enviarCodigo(id: string, codigo: string, limiteS = 4): Promise<{ ok: boolean; erro?: string; resposta?: string }> {
    const l = this.mapa.get(id);
    const antes = l?.vistas ?? 0;
    const r = this.codigo(id, codigo);
    if (!r.ok || !l) return r;
    const fim = () => (l.estado === "ok" ? { ok: true, resposta: l.mensagem.slice(0, 300) } : { ok: false, erro: l.mensagem.slice(0, 300) });
    // por voltas de 250 ms, e não pelo relógio: outro laço do login (vigiar) também dorme, e o tempo contado andaria aos saltos
    let voltasDepoisDaLinha = 0;
    for (let i = 0; i < limiteS * 4; i++) {
      await this.relogio.dormir(250);
      if (l.estado !== "aguardando") return fim();
      // o processo acabou: o fim dele muda o estado logo (o perfil da conta vem da API). Espera dentro do prazo, e nunca
      // pelo `concluido`, que inclui o registro na nuvem (sem prazo próprio) e seguraria a busca que trouxe o comando.
      if (!l.proc.vivo) continue;
      if (l.vistas > antes) {
        // a recusa costuma vir junto com o fim do processo: até 750 ms para o fim chegar e valer no lugar da linha
        if (++voltasDepoisDaLinha < 3) continue;
        const novas = l.saida.slice(-Math.min(l.vistas - antes, l.saida.length)).map(linhaDoLogin).filter(Boolean);
        if (novas.length) return { ok: true, resposta: novas.join(" ").slice(0, 300) };
      }
    }
    return { ok: true };
  }

  /** Desligamento do agente: encerra os logins em andamento. */
  encerrar(): void {
    for (const l of this.mapa.values()) if (l.proc.vivo) l.proc.terminar();
  }

  cancelar(id: string): { ok: boolean; erro?: string } {
    const l = this.mapa.get(id);
    if (!l) return { ok: false, erro: t("login desconhecido", "unknown sign-in") };
    l.cancelado = true;
    if (l.proc.vivo) l.proc.terminar();
    l.estado = "erro";
    l.mensagem = t("Cancelado.", "Canceled.");
    if (fs.existsSync(path.join(l.pasta, LOGIN_A_CONFERIR))) this.anotar(l);
    return { ok: true };
  }

  async finalizar(login: Login): Promise<void> {
    const esperava = this.aConferir.has(login.pasta);
    // provedor: os dois (a pasta é de uma conta só, seja de quem for)
    const dona = esperava && Object.values(this.trocador.estado.contas).find((c) => c.pasta === login.pasta);
    if (dona) {
      // o agente parou depois de a conta entrar e antes de tirar a anotação: falta só o que vem depois de ela entrar
      login.estado = "ok";
      login.conta = dona.id;
      login.mensagem = t(`${dona.email} conectada.`, `${dona.email} connected.`);
      await this.aoTerminar(login, dona.id);
      return this.conferido(login);
    }
    // o "navegador" e o endereço do login saem da pasta da conta (ela vira o CLAUDE_CONFIG_DIR dela)
    for (const f of [".abrir-login", ".login-aberto"]) fs.rmSync(path.join(login.pasta, f), { force: true });
    // undefined: o cofre de senhas não respondeu (ou o arquivo não abriu), e o login pode estar lá (0.33.3)
    let blob = await lerPasta(this.cred, login.pasta).catch(() => undefined);
    if (blob === undefined) return this.adiar(login, textoDoCofreMudo(login.email));
    // cancelado (ou a conta removida) enquanto esperava: horas depois, ela não aparece sozinha
    if (esperava && login.cancelado) return this.descartar(login);
    if (!blob || !hashToken(blob)) return this.semLogin(login);
    if (esperava && expiraEmDe(blob, "claude") <= this.relogio.agora()) {
      blob = await this.renovarNaEspera(login, blob);
      if (!blob) return;
    }
    // sem a API para dizer de quem é o login, na espera vale o que o assistente anotou na pasta
    const perfil = (await this.trocador.identidade(blob)) ?? (esperava ? this.trocador.perfilDaPasta(login.pasta) : null);
    if (!perfil) {
      return this.adiar(
        login,
        t(
          "Login feito, mas não consegui ler o perfil da conta agora. Não precisa entrar de novo: confiro sozinho a cada minuto.",
          "Signed in, but I could not read the account profile now. No need to sign in again: I check on my own every minute.",
        ),
      );
    }
    const pedido = (login.email ?? "").toLowerCase();
    const entrou = (perfil.email ?? "").toLowerCase();
    if (pedido && entrou !== pedido) {
      await this.descartar(login);
      login.estado = "erro";
      login.mensagem = login.janela?.privado
        ? t(
            `O login entrou como ${perfil.email}, não como ${login.email}. Tente de novo e, na janela que abrir, entre com ${login.email}.`,
            `The sign-in came in as ${perfil.email}, not as ${login.email}. Try again and, in the window that opens, sign in with ${login.email}.`,
          )
        : t(
            `O navegador entrou como ${perfil.email}, não como ${login.email}. Saia da conta no navegador ` + "(ou abra o link numa janela anônima) e tente de novo.",
            `The browser signed in as ${perfil.email}, not as ${login.email}. Sign out of the account in the browser ` + "(or open the link in a private window) and try again.",
          );
      this.trocador.evento("erro", `Login pedido para ${login.email} entrou como ${perfil.email}; descartado.`, { login: login.id });
      await this.aoTerminar(login, null);
      return;
    }
    if (login.proprio) return this.finalizarProprio(login, login.proprio, perfil, blob);
    const r = await this.trocador.geral.com(async (): Promise<{ id: string } | { impede: Impede }> => {
      const existente = this.trocador.contaDoPerfil(perfil);
      const impede = await this.impedeEntrar(login, existente, blob);
      if (impede) return { impede };
      let id: string;
      let texto: string;
      if (existente) {
        const c = this.trocador.estado.contas[existente]!;
        const antiga = c.pasta;
        if (!(await this.trocador.porEmUso(existente, blob))) return { impede: "mudo" };
        Object.assign(c, { pasta: login.pasta, precisaLogin: false, erro: null, versaoCofre: c.versaoCofre });
        if (antiga !== login.pasta) await this.cred.apagar(antiga);
        id = existente;
        texto = t(`${perfil.email} entrou de novo.`, `${perfil.email} signed in again.`);
      } else {
        id = this.trocador.registrar(perfil, login.pasta, blob);
        texto = t(`${perfil.email} (${perfil.org ?? "sem organização"}) conectada.`, `${perfil.email} (${perfil.org ?? "no organization"}) connected.`);
      }
      login.estado = "ok";
      login.mensagem = texto;
      login.conta = id;
      this.trocador.evento("conexao", texto, { conta: id, login: login.id });
      return { id };
    });
    if ("impede" in r) return this.naoEntrou(login, r.impede, perfil);
    await this.aoTerminar(login, r.id);
    this.conferido(login);
  }

  /**
   * O acesso venceu enquanto o login esperava. Renovar, na pasta dele, prova que ele ainda vale: sem a prova, um login morto
   * tomaria o lugar do que está no cofre. Null: segue à espera, ou a conta já entrou de novo e ele saiu.
   */
  private async renovarNaEspera(login: Login, blob: Blob): Promise<Blob | null> {
    const perfil = this.trocador.perfilDaPasta(login.pasta);
    const existente = perfil && this.trocador.contaDoPerfil(perfil);
    if (existente && (await this.impedimento(login, existente, blob)) === "antigo") {
      await this.naoEntrou(login, "antigo", perfil);
      return null;
    }
    const agora = this.relogio.agora();
    if (agora < (login.renovarEm ?? 0)) return null;
    let morto = false;
    for (const tentativa of [0, 1] as const) {
      const r = await this.cli.renovar(login.pasta, tentativa).catch(() => undefined);
      const novo = await lerPasta(this.cred, login.pasta).catch(() => undefined);
      if (novo === undefined) return null; // o cofre emudeceu de novo: o que o assistente disse agora não prova nada
      if (novo && (expiraEmDe(novo, "claude") > this.relogio.agora() || (tentativa === 1 && loginRespondeu(r)))) return novo;
      if (r && LOGIN_MORTO.test(`${r.saida}\n${r.erro}`)) morto = true;
    }
    login.renovarEm = agora + RECUO_RENOVAR_S;
    login.tropecoDesde ??= agora;
    if (!morto && agora - login.tropecoDesde < PEDIR_LOGIN_APOS_S) return null;
    // nada é apagado (o assistente também diz "sem login" quando o cofre não responde a ele), e daqui em diante se tenta uma vez por dia
    const texto = t(
      `O login${login.email ? ` de ${login.email}` : ""} venceu antes de eu conseguir conferir, e não renovou: entre de novo nessa conta.`,
      `The sign-in${login.email ? ` of ${login.email}` : ""} expired before I could check it, and did not refresh: sign in to that account again.`,
    );
    login.renovarEm = agora + 86_400;
    if (login.mensagem !== texto) this.trocador.evento("aviso", texto, { login: login.id });
    login.mensagem = texto;
    return null;
  }

  /** O cofre respondeu, e não há login na pasta: ele não terminou, e a pasta sai. */
  private semLogin(login: Login): void {
    const esperava = this.aConferir.has(login.pasta);
    if (login.interrompido && this.relogio.agora() - login.iniciadaEm < LOGIN_ATE_S) return;
    if (login.estado === "aguardando" || esperava) {
      login.estado = "erro";
      const ultimo = [...login.saida].reverse().find((l) => l.trim()) ?? "";
      login.mensagem = t(`O login não terminou. ${ultimo}`, `The sign-in did not finish. ${ultimo}`).trim();
      // quem pediu leu que a conta talvez aparecesse sozinha (e pode já ter entrado de novo)
      const entrouDepois = [...this.mapa.values()].some((l) => l.estado === "ok" && l.email === login.email && l.iniciadaEm >= login.iniciadaEm);
      if (esperava && !entrouDepois) this.trocador.evento("aviso", `O login${login.email ? ` de ${login.email}` : ""} não terminou: entre de novo.`, { login: login.id });
    }
    this.tirarPasta(login);
  }

  /** O login sai deste computador. */
  private async descartar(login: Login): Promise<void> {
    await this.cred.apagar(login.pasta);
    this.tirarPasta(login);
  }

  /**
   * Se a pasta não sair (no Windows, outro programa com o arquivo aberto), a saída fica anotada e se repete a cada minuto: o que
   * sobrasse nela entraria pela arrumação das pastas, sem ninguém saber que foi recusado (0.33.3).
   */
  private tirarPasta(login: Login): void {
    try {
      fs.rmSync(login.pasta, { recursive: true, force: true });
      this.aConferir.delete(login.pasta);
    } catch {
      login.cancelado = true;
      this.aConferir.set(login.pasta, login);
      this.anotar(login);
    }
  }

  /** O último passo antes de a conta passar a esta pasta, dentro da trava. */
  private async impedeEntrar(login: Login, existente: string | null, blob: Blob): Promise<Impede | null> {
    const impede = await this.impedimento(login, existente, blob);
    if (impede) return impede;
    // ainda ninguém mais usa esta pasta: depois, a cópia do arquivo podia cair por cima de um login já renovado
    await this.cred.recolher?.(login.pasta).catch(() => undefined);
    // o Cancelar, ou a conta removida, pode ter chegado durante a conferência
    return login.cancelado && this.aConferir.has(login.pasta) ? "cancelado" : null;
  }

  /**
   * O que impede a conta de passar a este login agora (null = nada). A pasta de antes só sai com o login novo guardado, e quem
   * diz isso é uma leitura feita na hora (0.33.3). `antigo`: enquanto este esperava, a conta ganhou aqui um login emitido depois.
   */
  private async impedimento(login: Login, existente: string | null, blob: Blob): Promise<Impede | null> {
    try {
      if (!hashToken(await lerPasta(this.cred, login.pasta))) return "vazio";
      const c = existente ? this.trocador.estado.contas[existente]! : null;
      if (!c || !this.aConferir.has(login.pasta) || c.precisaLogin || (login.proprio && !c.proprio)) return null;
      const atual = await lerPasta(this.cred, this.trocador.entradaDe(c.id));
      return oauth(atual).refreshToken && maisNovo(atual, blob, "claude") >= 0 ? "antigo" : null;
    } catch {
      return "mudo";
    }
  }

  private async naoEntrou(login: Login, impede: Impede, perfil: Perfil): Promise<void> {
    if (impede === "mudo") return this.adiar(login, textoDoCofreMudo(login.email));
    if (impede === "vazio") return this.semLogin(login);
    await this.descartar(login);
    if (impede === "cancelado") return;
    login.estado = "ok";
    login.mensagem = t(`${perfil.email} já entrou de novo depois deste login: ele não faz falta.`, `${perfil.email} already signed in again after this sign-in: it is not needed.`);
    this.trocador.evento("info", login.mensagem, { login: login.id });
  }

  /** O login próprio espera a conta sair da mão deste computador, o que leva minutos. Horas, e quem pediu fica sabendo, uma vez. */
  private ocupada(login: Login): void {
    const agora = this.relogio.agora();
    login.ocupadaDesde ??= agora;
    const texto = t(
      `O login de ${login.email} está guardado e ainda não pôde entrar: a conta segue ocupada neste computador. Ele entra sozinho quando ela for solta.`,
      `The sign-in of ${login.email} is kept and could not enter yet: the account is still busy on this computer. It enters on its own once the account is released.`,
    );
    if (agora - login.ocupadaDesde < PEDIR_LOGIN_APOS_S || login.mensagem === texto) return;
    login.mensagem = texto;
    this.trocador.evento("aviso", texto, { login: login.id });
  }

  /**
   * O fim do Entrar só deste computador (0.28.0). A conta local passa a usar o login novo como login próprio: ele
   * nunca vai ao cofre comum (o registro da nuvem não é chamado; quem sobe é o cofre próprio, no aoTerminar) e o login
   * comum que outro computador usa segue intocado. Recusa se o login voltou de outra conta da nuvem (mesmo e-mail,
   * outra organização) ou se o login comum da conta está em uso aqui agora.
   */
  private async finalizarProprio(login: Login, pedido: PedidoProprio, perfil: Perfil, blob: Blob): Promise<void> {
    const r = await this.trocador.geral.com(async (): Promise<{ id: string } | { erro: string } | { impede: Impede }> => {
      const existente = this.trocador.contaDoPerfil(perfil);
      const contas = this.trocador.estado.contas;
      const c = existente ? contas[existente]! : null;
      // provedor: os dois (o conta_id da nuvem é um só entre os provedores)
      const outra = Object.values(contas).find((x) => x.contaId === pedido.contaId && x.id !== existente);
      const outraOrg = !!pedido.organizacaoId && !!perfil.orgUuid && perfil.orgUuid !== pedido.organizacaoId;
      if ((c?.contaId && c.contaId !== pedido.contaId) || outra || outraOrg) {
        return { erro: t("O login voltou de outra conta (mesmo e-mail, outra organização). Tente de novo e escolha a organização da conta pedida.", "The sign-in came back from another account (same email, another organization). Try again and choose the organization of the requested account.") };
      }
      const b = existente ? pedido.bloqueio(existente) : null;
      // quem esperou leu que não precisava entrar de novo: uma leitura de segundos da mesma conta não joga o login fora
      if (b?.passageiro && this.aConferir.has(login.pasta)) {
        this.ocupada(login);
        return { impede: "mudo" };
      }
      if (b) return { erro: b.motivo };
      const impede = await this.impedeEntrar(login, existente, blob);
      if (impede) return { impede };
      let id: string;
      if (c) {
        const antiga = c.pasta;
        const versaoProprio = c.proprio ? c.versaoProprio ?? null : null;
        if (c.loginEspera && antiga !== login.pasta) {
          // o login comum que esperava para subir só existe aqui: fica numa cópia à parte antes de a pasta sair (0.34.4)
          const comum = await lerPasta(this.cred, antiga);
          if (oauth(comum).refreshToken && !this.trocador.guardarCopiaDaPrincipal(comum!)) return { impede: "mudo" };
        }
        Object.assign(c, { pasta: login.pasta, precisaLogin: false, erro: null, contaId: pedido.contaId, proprio: true, versaoProprio });
        if (antiga !== login.pasta) await this.cred.apagar(antiga);
        id = c.id;
      } else {
        id = this.trocador.registrar(perfil, login.pasta, blob);
        Object.assign(contas[id]!, { contaId: pedido.contaId, proprio: true, versaoProprio: null });
      }
      return { id };
    });
    if ("impede" in r) return this.naoEntrou(login, r.impede, perfil);
    if ("erro" in r) {
      await this.descartar(login);
      login.estado = "erro";
      login.mensagem = r.erro;
      this.trocador.evento("erro", `Login próprio de ${login.email} não ficou: ${r.erro}`, { login: login.id });
      await this.aoTerminar(login, null);
      return;
    }
    login.estado = "ok";
    login.mensagem = t(`${perfil.email} entrou neste computador (login próprio).`, `${perfil.email} signed in on this computer (own sign-in).`);
    login.conta = r.id;
    this.trocador.evento("conexao", login.mensagem, { conta: r.id, login: login.id });
    await this.aoTerminar(login, r.id);
    this.conferido(login);
  }
}
