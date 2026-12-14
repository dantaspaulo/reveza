// Conectar conta pelo login oficial, numa pasta própria (~/.reveza/contas/<id> vira o CLAUDE_CONFIG_DIR dela).
// O login só vale se a conta que voltou é a pedida: o navegador já logado em outra conta autorizaria a errada.

import * as fs from "node:fs";
import { randomBytes } from "node:crypto";
import * as path from "node:path";
import type { Abertura } from "./abrir-login.js";
import type { Perfil } from "./anthropic.js";
import type { Cli } from "./claudecli.js";
import { t } from "./i18n.js";
import { enderecoDoLogin } from "./navegador.js";
import type { Blob } from "./credenciais/blob.js";
import type { Credenciais } from "./credenciais/tipos.js";
import type { Trocador } from "./troca.js";
import type { Processo } from "./util/executor.js";
import type { Relogio } from "./util/tempo.js";

export type EstadoLogin = "aguardando" | "ok" | "erro";

export interface Login {
  id: string;
  email: string | null;
  estado: EstadoLogin;
  /** O endereço para outro aparelho (o da página do código). O deste computador o agente nunca guarda. */
  url: string | null;
  /** Onde o login abriu neste computador (abrir-login.js), quando abriu. */
  janela: Abertura | null;
  mensagem: string;
  iniciadaEm: number;
  conta: string | null;
  pasta: string;
  saida: string[];
  /** Quantas linhas o login já escreveu (a `saida` guarda só as últimas): a resposta ao código são as que vêm depois. */
  vistas: number;
  proc: Processo;
  /** Resolve quando o login terminou e foi conferido. */
  concluido: Promise<void>;
  /** O Entrar só deste computador (0.28.0): a conta da nuvem pedida. null = o login comum de sempre. */
  proprio: PedidoProprio | null;
}

/** O pedido de login próprio (0.28.0): a conta da nuvem e quem diz se a conta local pode passar a ele agora. */
export interface PedidoProprio {
  contaId: string;
  /** A organização da conta, que a nuvem pôs no pedido: o login que volta de outra é descartado (null = não confere). */
  organizacaoId: string | null;
  /** Por que a conta local não pode virar login próprio agora (null = pode). Conferido de novo no fim do login. */
  bloqueio: (id: string) => string | null;
}

/**
 * O código de verificação que o login manda por e-mail (só números) vai na página do login, no navegador; aqui vai o
 * código comprido que a página mostra no fim. O Claude Code 2.1.332 responde ao do e-mail "That looks like a
 * verification code" e segue esperando: no painel, parecia que nada acontecia (30/11/2026).
 */
export function pareceCodigoDoEmail(codigo: string): boolean {
  return /^\d{4,10}$/.test(codigo.replace(/[\s-]/g, ""));
}

/** Uma linha do login para mostrar: sem cor de terminal e sem o "Paste code here if prompted >" que vem antes. */
function linhaDoLogin(l: string): string {
  // eslint-disable-next-line no-control-regex
  return l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/^.*?if prompted\s*>\s*/i, "").trim();
}

// Só letras, números e . _ % + - (começando por letra ou número): um hífen na frente viraria opção na linha de comando
// do login, e nenhum caractere especial de shell chega ao programa, nem no Windows (auditoria de 11/10/2026).
export const EMAIL_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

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

  constructor(
    private trocador: Trocador,
    private cred: Credenciais,
    private cli: Cli,
    private relogio: Relogio,
    private aoTerminar: (login: Login, id: string | null) => Promise<void>,
  ) {}

  /** Pastas com login em andamento: a arrumação de pastas não mexe nelas. */
  pastas(): Set<string> {
    return new Set([...this.mapa.values()].filter((l) => l.estado === "aguardando").map((l) => l.pasta));
  }

  publico(): Record<string, unknown>[] {
    const t = this.relogio.agora();
    return [...this.mapa.values()]
      .filter((l) => t - l.iniciadaEm < 3600)
      .map(({ id, email, estado, url, janela, mensagem, iniciadaEm }) => ({ id, email, estado, url, janela, mensagem, iniciadaEm }));
  }

  iniciar(email: string | null, proprio: PedidoProprio | null = null): Login {
    if (email !== null && !EMAIL_VALIDO.test(email)) throw new Error(t("e-mail inválido", "invalid email"));
    if (proprio && !email) throw new Error(t("o login próprio precisa do e-mail da conta", "the own sign-in needs the account email"));
    const id = randomBytes(16).toString("hex");
    const pasta = this.trocador.novaPasta();
    const proc = this.cli.login(pasta, email);
    const login: Login = {
      id,
      email: email ? email.toLowerCase() : null,
      estado: "aguardando",
      url: null,
      janela: null,
      mensagem: t("Abrindo o login oficial…", "Opening the official sign-in…"),
      iniciadaEm: this.relogio.agora(),
      conta: null,
      pasta,
      saida: [],
      vistas: 0,
      proc,
      concluido: Promise.resolve(),
      proprio,
    };
    this.mapa.set(id, login);
    proc.aoLinha((linha) => {
      login.saida.push(linha.slice(0, 300));
      login.saida.splice(0, Math.max(0, login.saida.length - 40));
      login.vistas++;
      // o primeiro endereço https da saída é o do login oficial para outro aparelho (o Claude Code 2.1.29x imprime "If
      // the browser didn't open, visit: https://claude.com/cai/oauth/authorize?..."); sem pontuação grudada no fim
      const m = /https:\/\/[^\s"'<>]+/.exec(linha);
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
      proc.aoFim(() => void this.finalizar(login).catch(() => undefined).finally(resolve));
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
    const limite = this.relogio.agora() + 15 * 60;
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
    const c = codigo.trim();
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
   * na saída do processo (30/11/2026). O código nunca volta na resposta.
   */
  async enviarCodigo(id: string, codigo: string, limiteS = 4): Promise<{ ok: boolean; erro?: string; resposta?: string }> {
    const l = this.mapa.get(id);
    const antes = l?.vistas ?? 0;
    const r = this.codigo(id, codigo);
    if (!r.ok || !l) return r;
    const c = codigo.trim();
    const semCodigo = (s: string) => s.split(c).join("…").slice(0, 300);
    const fim = () => (l.estado === "ok" ? { ok: true, resposta: semCodigo(l.mensagem) } : { ok: false, erro: semCodigo(l.mensagem) });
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
        if (novas.length) return { ok: true, resposta: semCodigo(novas.join(" ")) };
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
    if (l.proc.vivo) l.proc.terminar();
    l.estado = "erro";
    l.mensagem = t("Cancelado.", "Canceled.");
    return { ok: true };
  }

  async finalizar(login: Login): Promise<void> {
    // o "navegador" e o endereço do login saem da pasta da conta (ela vira o CLAUDE_CONFIG_DIR dela)
    for (const f of [".abrir-login", ".login-aberto"]) fs.rmSync(path.join(login.pasta, f), { force: true });
    const blob = await this.cred.ler(login.pasta);
    if (!blob) {
      if (login.estado === "aguardando") {
        login.estado = "erro";
        const ultimo = [...login.saida].reverse().find((l) => l.trim()) ?? "";
        login.mensagem = t(`O login não terminou. ${ultimo}`, `The sign-in did not finish. ${ultimo}`).trim();
      }
      fs.rmSync(login.pasta, { recursive: true, force: true });
      return;
    }
    const perfil = await this.trocador.identidade(blob);
    if (!perfil) {
      login.estado = "erro";
      login.mensagem = t("Login feito, mas não consegui ler o perfil da conta.", "Signed in, but I could not read the account profile.");
      return;
    }
    const pedido = (login.email ?? "").toLowerCase();
    const entrou = (perfil.email ?? "").toLowerCase();
    if (pedido && entrou !== pedido) {
      await this.cred.apagar(login.pasta);
      fs.rmSync(login.pasta, { recursive: true, force: true });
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
    const id = await this.trocador.geral.com(async () => {
      const existente = this.trocador.contaDoPerfil(perfil);
      let id: string;
      let texto: string;
      if (existente) {
        const c = this.trocador.estado.contas[existente]!;
        const antiga = c.pasta;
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
      return id;
    });
    await this.aoTerminar(login, id);
  }

  /**
   * O fim do Entrar só deste computador (0.28.0). A conta local passa a usar o login novo como login próprio: ele
   * nunca vai ao cofre comum (o registro da nuvem não é chamado; quem sobe é o cofre próprio, no aoTerminar) e o login
   * comum que outro computador usa segue intocado. Recusa se o login voltou de outra conta da nuvem (mesmo e-mail,
   * outra organização) ou se o login comum da conta está em uso aqui agora.
   */
  private async finalizarProprio(login: Login, pedido: PedidoProprio, perfil: Perfil, blob: Blob): Promise<void> {
    const r = await this.trocador.geral.com(async (): Promise<{ id: string } | { erro: string }> => {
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
      if (b) return { erro: b };
      let id: string;
      if (c) {
        const antiga = c.pasta;
        const versaoProprio = c.proprio ? c.versaoProprio ?? null : null;
        Object.assign(c, { pasta: login.pasta, precisaLogin: false, erro: null, contaId: pedido.contaId, proprio: true, versaoProprio });
        if (antiga !== login.pasta) await this.cred.apagar(antiga);
        id = c.id;
      } else {
        id = this.trocador.registrar(perfil, login.pasta, blob);
        Object.assign(contas[id]!, { contaId: pedido.contaId, proprio: true, versaoProprio: null });
      }
      return { id };
    });
    if ("erro" in r) {
      await this.cred.apagar(login.pasta);
      fs.rmSync(login.pasta, { recursive: true, force: true });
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
  }
}
