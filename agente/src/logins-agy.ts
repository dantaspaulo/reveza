// Conectar conta do agy pelo painel (v4), o irmão do Logins (logins.ts) para o outro provedor.
//
// O login do agy é diferente do do Claude num ponto que manda em tudo aqui: não há pasta por conta. O programa
// guarda UM token, no arquivo ativo (~/.gemini/antigravity-cli/antigravity-oauth-token), e só abre o login
// quando não acha token válido nele. Então conectar uma conta nova por este caminho é:
//   1. guardar o token ativo na memória (a foto) e apagar o arquivo — é isso que faz o `agy` nascer no login;
//   2. rodar o `agy`: com navegador no computador ele abre o navegador; sem (servidor/SSH), imprime o endereço
//      do Google e espera o código colado na entrada — o endereço sai pelas linhas, o código entra por
//      `codigo()`, como no login do Claude;
//   3. quando o token novo aparece no arquivo, conferir a conta (o e-mail que o PRÓPRIO arquivo declara,
//      `id_token_email` — o mesmo que a importação usa), importar o token pelo caminho do `reveza agy importar`
//      e RESTAURAR a foto: a conta nova entra no rodízio como conta importada, nunca como a ativa deste
//      computador (quem a ativa depois é a decisão, local ou da nuvem, como qualquer conta).
// A restauração acontece em todo desfecho — sucesso, erro, código errado, cancelamento — e o token novo nunca
// aparece em log nem em evento: só o e-mail e o resultado.
//
// Enquanto um login destes está aberto, o arquivo ativo não é de nenhuma conta do rodízio: o Agente segura o
// ciclo do agy, a posse da ativa dele e a atribuição da nuvem até ele terminar (agente.ts). E ele só começa
// sem nenhum processo do agy rodando (obstaculo): uma sessão aberta segura o token na memória e pode regravar
// o arquivo ao renovar, por cima do login — o erro é claro e pede para fechar e tentar de novo.

import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import type { AgyCli } from "./agycli.js";
import { emailDoTokenDe, oauthDe, type Blob } from "./credenciais/blob.js";
import type { CredenciaisAgyArquivo } from "./credenciais/agy.js";
import { PRINCIPAL } from "./credenciais/tipos.js";
import { t } from "./i18n.js";
import { EMAIL_VALIDO } from "./logins.js";
import type { Trocador } from "./troca.js";
import type { Processo } from "./util/executor.js";
import type { Relogio } from "./util/tempo.js";

export type EstadoLoginAgy = "aguardando" | "ok" | "erro";

export interface LoginAgy {
  id: string;
  email: string;
  estado: EstadoLoginAgy;
  /** O endereço do login do Google, para abrir em qualquer aparelho; a página devolve um código. */
  url: string | null;
  mensagem: string;
  iniciadaEm: number;
  conta: string | null;
  saida: string[];
  proc: Processo;
  /** Resolve quando o login terminou (ou não) e o token ativo foi restaurado. */
  concluido: Promise<void>;
}

export const TEXTO_DO_LOGIN_AGY =
  "Se o agy abriu o navegador neste computador, entre por lá na conta Google. Senão, abra o endereço do login (em qualquer aparelho), entre na conta e cole aqui o código que a página mostrar.";

const TEXTO_DO_LOGIN_AGY_EN =
  "If agy opened the browser on this computer, sign in there with the Google account. Otherwise, open the sign-in address (on any device), sign in to the account and paste the code the page shows here.";

export class LoginsAgy {
  mapa = new Map<string, LoginAgy>();
  /** A foto do token que estava ativo quando cada login começou (null: não havia token). Nunca sai daqui. */
  private fotos = new Map<string, Blob | null>();
  private fins = new Map<string, Promise<void>>();
  private restaurados = new Set<string>();

  constructor(
    private trocador: Trocador,
    private cred: CredenciaisAgyArquivo,
    private cli: AgyCli,
    private relogio: Relogio,
    /** A pasta de trabalho do processo de login (o token NÃO mora nela: mora no arquivo ativo). */
    private pastaTrabalho: string,
    /** O caminho do `reveza agy importar` para um token só: cadastra e devolve a conta (importar-agy.ts). */
    private importar: (blob: Blob) => Promise<{ id: string; email: string | null } | null>,
    private aoTerminar: (login: LoginAgy, id: string | null) => Promise<void>,
  ) {}

  emAndamento(): boolean {
    return [...this.mapa.values()].some((l) => l.estado === "aguardando");
  }

  /** Logins em andamento ou recentes, para quem acompanha (o formato do publico() do Logins, com o provedor). */
  publico(): Record<string, unknown>[] {
    const t = this.relogio.agora();
    return [...this.mapa.values()]
      .filter((l) => t - l.iniciadaEm < 3600)
      .map(({ id, email, estado, url, mensagem, iniciadaEm }) => ({ id, email, estado, url, janela: null, mensagem, iniciadaEm, provedor: "agy" }));
  }

  /**
   * O que impede um login do agy de começar agora, em palavras para o painel — ou null, se pode. Um login por
   * vez (o arquivo ativo é um só), nenhum processo do agy rodando (ver o cabeçalho) e o token ativo legível:
   * ilegível, apagar seria destruir o login de quem está ativo, então nem começa.
   */
  async obstaculo(): Promise<string | null> {
    if (this.emAndamento())
      return t(
        "já há um login do agy em andamento neste computador; termine ou cancele ele antes de abrir outro",
        "an agy sign-in is already in progress on this computer; finish or cancel it before opening another",
      );
    const n = await this.cli.processosEmCurso();
    if (n < 0)
      return t(
        "não consegui conferir se há sessões do agy abertas neste computador; tente de novo em alguns segundos",
        "I could not check whether agy sessions are open on this computer; try again in a few seconds",
      );
    if (n > 0)
      return t(
        "há uma sessão do agy aberta neste computador: feche as sessões do agy e tente de novo (o login mexe no arquivo de token que elas usam)",
        "an agy session is open on this computer: close the agy sessions and try again (the sign-in touches the token file they use)",
      );
    try {
      await this.cred.lerEstrito(PRINCIPAL);
    } catch {
      return t(
        "o arquivo de token do agy deste computador está ilegível; o login não começou",
        "this computer's agy token file is unreadable; the sign-in did not start",
      );
    }
    return null;
  }

  async iniciar(email: string): Promise<LoginAgy> {
    if (!EMAIL_VALIDO.test(email)) throw new Error(t("e-mail inválido", "invalid email"));
    const id = randomBytes(16).toString("hex");
    // a foto e o apagar: sem token no arquivo, o processo nasce no login. Se a leitura estrita falhar aqui
    // (corrida com o obstaculo), o erro sobe e nada foi apagado.
    const foto = await this.cred.lerEstrito(PRINCIPAL);
    this.fotos.set(id, foto);
    let proc: Processo;
    try {
      await this.cred.apagar(PRINCIPAL);
      fs.mkdirSync(this.pastaTrabalho, { recursive: true });
      proc = this.cli.login(this.pastaTrabalho, email);
    } catch (e) {
      // o login nem nasceu: a foto volta agora, senão o computador ficava sem a conta que estava ativa
      this.restaurados.add(id);
      this.fotos.delete(id);
      if (foto) await this.cred.gravar(PRINCIPAL, foto).catch(() => undefined);
      throw e;
    }
    const login: LoginAgy = {
      id,
      email: email.toLowerCase(),
      estado: "aguardando",
      url: null,
      mensagem: t("Abrindo o login do agy…", "Opening the agy sign-in…"),
      iniciadaEm: this.relogio.agora(),
      conta: null,
      saida: [],
      proc,
      concluido: Promise.resolve(),
    };
    this.mapa.set(id, login);
    proc.aoLinha((linha) => {
      login.saida.push(linha.slice(0, 300));
      login.saida.splice(0, Math.max(0, login.saida.length - 40));
      // o primeiro endereço https da saída é o do login do Google para outro aparelho (sem pontuação no fim)
      const m = /https:\/\/[^\s"'<>]+/.exec(linha);
      if (m && !login.url) {
        login.url = m[0].replace(/[).,;]+$/, "");
        login.mensagem = t(TEXTO_DO_LOGIN_AGY, TEXTO_DO_LOGIN_AGY_EN);
      }
    });
    login.concluido = new Promise<void>((resolve) => {
      proc.aoFim(() => void this.finalizarUmaVez(login).finally(resolve));
    });
    void this.vigiar(login);
    this.trocador.evento("conexao", `Login do agy iniciado para ${email}.`, { login: id, provedor: "agy" });
    return login;
  }

  /** Espera o endereço do login aparecer na saída (até `limiteS`), como o aguardarEndereco do Logins. */
  async aguardarEndereco(login: LoginAgy, limiteS = 15): Promise<void> {
    const ate = this.relogio.agoraMs() + limiteS * 1000;
    while (login.estado === "aguardando" && !login.url && this.relogio.agoraMs() < ate) {
      await this.relogio.dormir(250);
    }
  }

  /**
   * O sinal de que o login terminou é o token novo no arquivo ativo (o processo, depois de logar, seguiria
   * para a sessão interativa: ele é encerrado aqui, o papel dele acabou). Desiste em 15 min, como o do Claude.
   */
  private async vigiar(login: LoginAgy): Promise<void> {
    const limite = this.relogio.agora() + 15 * 60;
    while (login.estado === "aguardando") {
      if (this.relogio.agora() > limite) {
        if (login.proc.vivo) login.proc.terminar();
        await this.finalizarUmaVez(login);
        return;
      }
      const blob = await this.cred.ler(PRINCIPAL).catch(() => null);
      if (blob && oauthDe(blob, "agy").accessToken) {
        if (login.proc.vivo) login.proc.terminar();
        await this.finalizarUmaVez(login);
        return;
      }
      if (!login.proc.vivo) {
        await this.finalizarUmaVez(login);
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
    if (!l.proc.vivo || !l.proc.escrever(c + "\n")) return { ok: false, erro: t("o login já terminou", "the sign-in has already finished") };
    return { ok: true };
  }

  cancelar(id: string): { ok: boolean; erro?: string } {
    const l = this.mapa.get(id);
    if (!l) return { ok: false, erro: t("login desconhecido", "unknown sign-in") };
    if (l.estado === "aguardando") {
      l.estado = "erro";
      l.mensagem = t("Cancelado.", "Canceled.");
    }
    if (l.proc.vivo) l.proc.terminar();
    void this.finalizarUmaVez(l);
    return { ok: true };
  }

  /** Desligamento do agente: encerra os logins em andamento (o fim do processo dispara a restauração). */
  encerrar(): void {
    for (const l of this.mapa.values()) if (l.estado === "aguardando" && l.proc.vivo) l.proc.terminar();
  }

  private finalizarUmaVez(login: LoginAgy): Promise<void> {
    let fim = this.fins.get(login.id);
    if (!fim) {
      fim = this.finalizar(login);
      this.fins.set(login.id, fim);
    }
    return fim;
  }

  private async finalizar(login: LoginAgy): Promise<void> {
    // cancelado antes de concluir: nada a conferir nem importar — só restaurar (abaixo, no finally)
    const concluir = login.estado === "aguardando";
    try {
      if (concluir) {
        const blob = await this.cred.ler(PRINCIPAL).catch(() => null);
        if (!blob || !oauthDe(blob, "agy").accessToken) {
          login.estado = "erro";
          const ultimo = [...login.saida].reverse().find((l) => l.trim()) ?? "";
          login.mensagem = t(`O login do agy não terminou. ${ultimo}`, `The agy sign-in did not finish. ${ultimo}`).trim();
        } else {
          // a conta que voltou tem de ser a pedida: o navegador já logado em outra conta autorizaria a errada.
          // Quem diz de quem é o token é o próprio arquivo (id_token_email); sem ele, a importação descobre.
          const declarado = emailDoTokenDe(blob, "agy");
          if (declarado && declarado.toLowerCase() !== login.email) {
            login.estado = "erro";
            login.mensagem = t(
              `O login entrou como ${declarado}, não como ${login.email}. Tente de novo e, na página do login, entre com ${login.email}.`,
              `The sign-in came in as ${declarado}, not as ${login.email}. Try again and, on the sign-in page, sign in with ${login.email}.`,
            );
            this.trocador.evento("erro", `Login do agy pedido para ${login.email} entrou como ${declarado}; descartado.`, { login: login.id });
          } else {
            const imp = await this.importar(blob).catch(() => null);
            if (!imp) {
              login.estado = "erro";
              login.mensagem = t(
                "O login do agy terminou, mas não consegui cadastrar a conta no Reveza.",
                "The agy sign-in finished, but I could not register the account in Reveza.",
              );
            } else {
              login.estado = "ok";
              login.conta = imp.id;
              login.mensagem = t(`${imp.email ?? login.email} (conta do agy) conectada.`, `${imp.email ?? login.email} (agy account) connected.`);
              this.trocador.evento("conexao", login.mensagem, { conta: imp.id, login: login.id });
            }
          }
        }
      }
    } finally {
      await this.restaurar(login);
    }
    if (concluir) await this.aoTerminar(login, login.estado === "ok" ? login.conta : null);
  }

  /** A foto volta ao arquivo ativo, uma vez por login, aconteça o que acontecer com o login. */
  private async restaurar(login: LoginAgy): Promise<void> {
    if (this.restaurados.has(login.id)) return;
    this.restaurados.add(login.id);
    const foto = this.fotos.get(login.id) ?? null;
    this.fotos.delete(login.id);
    try {
      if (foto) await this.cred.gravar(PRINCIPAL, foto);
      else await this.cred.apagar(PRINCIPAL);
    } catch (e) {
      this.trocador.evento(
        "erro",
        `Não consegui restaurar o token do agy que estava ativo antes do login de ${login.email}: ${(e as Error).message}`,
        { login: login.id },
      );
    }
  }
}
