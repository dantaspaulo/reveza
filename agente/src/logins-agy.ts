// Conectar conta do agy pelo painel (v4), o irmão do Logins (logins.ts) para o outro provedor.
//
// O login do agy é diferente do do Claude num ponto que manda em tudo aqui: não há pasta por conta. O programa
// guarda UM token, no arquivo ativo (~/.gemini/antigravity-cli/antigravity-oauth-token), e só abre o login
// quando não acha token válido nele. Então conectar uma conta nova por este caminho é:
//   1. tirar o arquivo ativo do lugar, para a pasta deste login: é isso que faz o `agy` nascer no login;
//   2. rodar o `agy`: com navegador no computador ele abre o navegador; sem (servidor/SSH), imprime o endereço
//      do Google e espera o código colado na entrada — o endereço sai pelas linhas, o código entra por
//      `codigo()`, como no login do Claude;
//   3. quando o token novo aparece no arquivo, conferir a conta (o e-mail que o PRÓPRIO arquivo declara,
//      `id_token_email` — o mesmo que a importação usa), importar o token pelo caminho do `reveza agy importar`
//      e DEVOLVER o arquivo de antes: a conta nova entra no rodízio como conta importada, nunca como a ativa deste
//      computador (quem a ativa depois é a decisão, local ou da nuvem, como qualquer conta).
// O de antes volta em todo desfecho (sucesso, erro, código errado, cancelamento, o agente que parou no meio), e o
// token novo nunca aparece em log nem em evento: só o e-mail e o resultado.
//
// O login novo que não abriu, ou que não se cadastrou, não se perde (0.33.5; antes, o de antes voltava por cima dele).
// Cada login tem uma pasta (`login-agy-guardado/<id>`), do começo até ele entrar ou sair: o pedido, o arquivo de antes e,
// se precisar esperar, o novo, que sai do lugar mudando de pasta, sem precisar abrir. `conferirDeNovo` repete o fim do
// login a cada minuto e depois de religar: a lista de quem espera é o disco. O que esperou só se confere com o arquivo de
// antes já no lugar, porque é com o login da conta que ele se compara.
//
// Enquanto o arquivo de antes não volta, o arquivo ativo não é de nenhuma conta do rodízio: o Agente segura o
// ciclo do agy, a posse da ativa dele e a atribuição da nuvem até lá (agente.ts). E um login só começa
// sem nenhum processo do agy rodando (obstaculo): uma sessão aberta segura o token na memória e pode regravar
// o arquivo ao renovar, por cima do login — o erro é claro e pede para fechar e tentar de novo.

import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { AgyCli } from "./agycli.js";
import { CodigoDoLogin } from "./codigo-do-login.js";
import { emailDoTokenDe, expiraEmDe, oauthDe, type Blob } from "./credenciais/blob.js";
import type { CredenciaisAgyArquivo } from "./credenciais/agy.js";
import { lerPasta, PRINCIPAL } from "./credenciais/tipos.js";
import { t } from "./i18n.js";
import { EMAIL_VALIDO, ID_VALIDO, ILEGIVEL_AVISO_S, PROCESSO_ACABADO, semAbrir } from "./logins.js";
import type { Trocador } from "./troca.js";
import { gravarAtomico, gravarJson, lerJson } from "./util/arquivos.js";
import type { Processo } from "./util/executor.js";
import type { Relogio } from "./util/tempo.js";

export type EstadoLoginAgy = "aguardando" | "ok" | "erro";

export interface LoginAgy {
  id: string;
  /** Vazio: o pedido que estava no disco ainda não abriu, e não se sabe que conta era. */
  email: string;
  /** A conta da nuvem que se pediu (Entrar de novo), quando o pedido a disse. */
  contaId: string | null;
  estado: EstadoLoginAgy;
  /** O endereço do login do Google, para abrir em qualquer aparelho; a página devolve um código. */
  url: string | null;
  mensagem: string;
  iniciadaEm: number;
  conta: string | null;
  /** A chave e os códigos colados deste login (0.34.5). */
  codigo: CodigoDoLogin;
  /** As últimas linhas dele, já sem o código colado: a última vai na mensagem, e a mensagem vai à nuvem. */
  saida: string[];
  proc: Processo;
  /** Resolve quando o login terminou (ou não) e foi conferido pela primeira vez. */
  concluido: Promise<void>;
  /** Não há mais nada a aproveitar dele: falta só o que ainda não se conseguiu devolver ou apagar. */
  encerrado: boolean;
  /** Não entrou na hora em que acabou: a conta pode ter ganhado outro login enquanto isso, aqui ou em outro computador. */
  esperou?: boolean;
  /** Já se avisou que o arquivo de antes não voltou. */
  preso?: boolean;
}

/** O pedido de um login, na pasta dele. */
const PEDIDO = "pedido.json";
/** O arquivo ativo de antes, na pasta do login (vazio: não havia). Enquanto está aqui, o arquivo ativo não é de conta nenhuma. */
const ANTES = "antes";

/** O que está no pedido, conferido: pela metade, poria no rodízio uma conta que ninguém pediu. */
function pedidoAnotado(v: unknown): Pick<LoginAgy, "email" | "contaId" | "iniciadaEm" | "encerrado"> | null {
  if (!v || typeof v !== "object") return null;
  const { email, contaId = null, iniciadaEm, encerrado } = v as Record<string, unknown>;
  if (typeof email !== "string" || email.length > 254 || !EMAIL_VALIDO.test(email) || typeof iniciadaEm !== "number") return null;
  if (contaId !== null && !(typeof contaId === "string" && ID_VALIDO.test(contaId))) return null;
  return { email, contaId, iniciadaEm, encerrado: encerrado === true };
}

/** Muda um arquivo de pasta, sem precisar abrir. `para` nunca fica pela metade, nem com as pastas em discos diferentes. */
function mover(de: string, para: string): void {
  fs.mkdirSync(path.dirname(para), { recursive: true, mode: 0o700 }); // a do agy pode ter sumido no meio do login
  try {
    fs.renameSync(de, para);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    gravarAtomico(para, fs.readFileSync(de)); // vai ao disco antes de a origem sair
    fs.rmSync(de);
  }
}

const textoDoArquivoMudo = (email: string) =>
  t(
    `O arquivo do login do agy não abriu, e ainda não sei se o login de ${email} terminou. Não precisa entrar de novo: guardei tudo e confiro sozinho a cada minuto. ` +
      "Se ele tiver dado certo, a conta aparece.",
    `The agy sign-in file did not open, and I do not know yet whether the sign-in of ${email} finished. No need to sign in again: I kept everything and check on my own every minute. ` +
      "If it worked, the account shows up.",
  );

const textoDoCadastro = (email: string) =>
  t(
    `O login do agy de ${email} terminou, mas não consegui cadastrar a conta no Reveza agora. Não precisa entrar de novo: guardei o login e tento sozinho a cada minuto.`,
    `The agy sign-in of ${email} finished, but I could not register the account in Reveza now. No need to sign in again: I kept the sign-in and try on my own every minute.`,
  );

/** O login do agy não pode começar agora; a mensagem diz por quê, para o painel. */
export class LoginRecusado extends Error {}

export const TEXTO_DO_LOGIN_AGY =
  "Se o agy abriu o navegador neste computador, entre por lá na conta Google. Senão, abra o endereço do login (em qualquer aparelho), entre na conta e cole aqui o código que a página mostrar.";

const TEXTO_DO_LOGIN_AGY_EN =
  "If agy opened the browser on this computer, sign in there with the Google account. Otherwise, open the sign-in address (on any device), sign in to the account and paste the code the page shows here.";

export class LoginsAgy {
  mapa = new Map<string, LoginAgy>();
  /** Os que acabaram e ainda têm pasta: o que esperar, devolver ou apagar. */
  private aConferir = new Map<string, LoginAgy>();
  private fins = new Map<string, Promise<void>>();

  constructor(
    private trocador: Trocador,
    private cred: CredenciaisAgyArquivo,
    private cli: AgyCli,
    private relogio: Relogio,
    /** A pasta de trabalho do processo de login (o token NÃO mora nela: mora no arquivo ativo). */
    private pastaTrabalho: string,
    /** O caminho do `reveza agy importar` para um token só: cadastra e devolve a conta (importar-agy.ts). */
    private importar: (blob: Blob, pedido: LoginAgy) => Promise<{ id: string; email: string | null } | null>,
    private aoTerminar: (login: LoginAgy, id: string | null) => Promise<void>,
  ) {}

  /** Há login aberto, ou o arquivo de antes de algum ainda não voltou: o arquivo ativo não é de conta nenhuma. */
  emAndamento(): boolean {
    return !this.lerAnotados() || [...this.mapa.values()].some((l) => l.estado === "aguardando" || this.temAntes(l));
  }

  private temAntes(l: LoginAgy): boolean {
    try {
      fs.lstatSync(this.antes(l)); // o arquivo ativo pode ser um atalho, que fora do lugar não leva a nada
      return true;
    } catch {
      return false;
    }
  }

  // As pastas dos logins ficam fora da pasta de trabalho do agy, que ele trata como um projeto dele.
  private get base(): string {
    return `${this.pastaTrabalho}-guardado`;
  }

  private pasta(l: LoginAgy): string {
    return path.join(this.base, l.id);
  }

  private antes(l: LoginAgy): string {
    return path.join(this.pasta(l), ANTES);
  }

  private anotar(l: LoginAgy): void {
    const { email, contaId, iniciadaEm, encerrado } = l;
    gravarJson(path.join(this.pasta(l), PEDIDO), { email, contaId, iniciadaEm, encerrado });
  }

  /** Os logins que ficaram no disco quando o agente parou. Falso: a lista não abriu, e não se sabe se há algum. */
  private lerAnotados(): boolean {
    let ids: string[] = [];
    try {
      ids = fs.readdirSync(this.base);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
    for (const id of ids) {
      if (!ID_VALIDO.test(id) || this.mapa.has(id)) continue;
      const iniciadaEm = this.relogio.agora();
      const login: LoginAgy = { id, email: "", contaId: null, iniciadaEm, encerrado: false, estado: "erro", url: null, mensagem: "", conta: null, codigo: new CodigoDoLogin(id), saida: [], proc: PROCESSO_ACABADO, concluido: Promise.resolve() };
      this.lerPedido(login);
      this.mapa.set(id, login);
      this.aConferir.set(id, login);
    }
    return true;
  }

  /** O pedido que está na pasta, no login que veio do disco. Falso: não abriu. */
  private lerPedido(l: LoginAgy): boolean {
    const pedido = pedidoAnotado(lerJson(path.join(this.pasta(l), PEDIDO)));
    if (pedido) Object.assign(l, pedido);
    return !!pedido;
  }

  /** Há login à espera de se conferir? (O que ficou sem pedido não conta: não se sabe de que conta ele é.) */
  esperando(): boolean {
    this.lerAnotados();
    return [...this.aConferir.values()].some((l) => l.email);
  }

  /** Repete o fim dos logins que ficaram à espera. O ciclo chama a cada minuto, sem esperar por isto. */
  async conferirDeNovo(): Promise<void> {
    this.lerAnotados();
    for (const l of [...this.aConferir.values()]) {
      // com o arquivo de antes de outro fora do lugar, o arquivo ativo não é o da conta com que este se compara
      if (![...this.mapa.values()].some((x) => x !== l && this.temAntes(x))) await this.finalizarUmaVez(l);
    }
  }

  /** Os logins que esperam por esta conta da nuvem (`email`: o da conta do agy daqui, se há): quem a remove cancela todos. */
  daConta(contaId: string, email: string | null): LoginAgy[] {
    this.lerAnotados();
    return [...this.aConferir.values()].filter((l) => (l.contaId ? l.contaId === contaId : !!email && l.email === email));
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

  /** `contaId`: a conta da nuvem que se pediu, quando quem pede sabe. */
  async iniciar(email: string, contaId: string | null = null): Promise<LoginAgy> {
    if (!EMAIL_VALIDO.test(email)) throw new Error(t("e-mail inválido", "invalid email"));
    // com a vez do Trocador: uma leitura ou uma troca do agy no meio perderia o arquivo ativo de baixo dela (0.33.6)
    return this.trocador.geral.com(() => this.iniciarDentro(email, contaId));
  }

  private async iniciarDentro(email: string, contaId: string | null): Promise<LoginAgy> {
    // enquanto este esperava a vez, outro login pode ter começado, ou a pessoa, aberto uma sessão do agy
    const porque = await this.obstaculo();
    if (porque) throw new LoginRecusado(porque);
    // Se a leitura estrita falhar aqui (corrida com o obstaculo), o erro sobe e nada saiu do lugar.
    const havia = await this.cred.lerEstrito(PRINCIPAL);
    const id = randomBytes(16).toString("hex");
    const login: LoginAgy = {
      id,
      email: email.toLowerCase(),
      contaId,
      estado: "aguardando",
      url: null,
      mensagem: t("Abrindo o login do agy…", "Opening the agy sign-in…"),
      iniciadaEm: this.relogio.agora(),
      conta: null,
      codigo: new CodigoDoLogin(id),
      saida: [],
      proc: PROCESSO_ACABADO,
      concluido: Promise.resolve(),
      encerrado: false,
    };
    try {
      // o pedido vem antes de qualquer mudança: o agente pode parar em qualquer ponto daqui para a frente
      this.anotar(login);
      // sem token no arquivo ativo, o processo nasce no login
      if (havia) mover(this.cred.nome(PRINCIPAL), this.antes(login));
      else gravarAtomico(this.antes(login), "");
      fs.mkdirSync(this.pastaTrabalho, { recursive: true });
      login.proc = this.cli.login(this.pastaTrabalho, email);
    } catch (e) {
      // o login nem nasceu: o de antes volta agora, senão o computador ficava sem a conta que estava ativa
      login.estado = "erro";
      this.sair(login);
      throw e;
    }
    const { proc } = login;
    this.mapa.set(id, login);
    proc.aoLinha((linha) => {
      const limpa = login.codigo.limpar(linha); // antes do corte: meio código não se reconhece
      login.saida.push(limpa.slice(0, 300));
      login.saida.splice(0, Math.max(0, login.saida.length - 40));
      // o primeiro endereço https da saída é o do login do Google para outro aparelho (sem pontuação no fim)
      const m = /https:\/\/[^\s"'<>]+/.exec(limpa);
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
    const c = l.codigo.abrir(codigo);
    if (c === null) return semAbrir(l.proc);
    if (!c || c.length > 4000) return { ok: false, erro: t("código vazio", "empty code") };
    if (/[\r\n\0]/.test(c)) return { ok: false, erro: t("o código é uma linha só", "the code must be a single line") };
    if (!l.proc.vivo || !l.proc.escrever(c + "\n")) return { ok: false, erro: t("o login já terminou", "the sign-in has already finished") };
    return { ok: true };
  }

  cancelar(id: string): { ok: boolean; erro?: string } {
    const l = this.mapa.get(id);
    if (!l) return { ok: false, erro: t("login desconhecido", "unknown sign-in") };
    if (l.estado === "aguardando" || this.aConferir.has(id)) {
      if (l.estado !== "ok") l.mensagem = t("Cancelado.", "Canceled.");
      if (l.estado === "aguardando") l.estado = "erro";
      l.encerrado = true;
      try {
        this.anotar(l); // o fim dele pode esperar a vez do ciclo, e o agente pode parar antes
      } catch {
        // sem disco, vale a memória até o agente parar
      }
    }
    if (l.proc.vivo) l.proc.terminar();
    void this.finalizarUmaVez(l);
    return { ok: true };
  }

  /** Desligamento do agente: encerra os logins em andamento (o fim do processo dispara a devolução do de antes). */
  encerrar(): void {
    for (const l of this.mapa.values()) if (l.estado === "aguardando" && l.proc.vivo) l.proc.terminar();
  }

  /** O fim de um login, um por vez. Enquanto a pasta dele existir, ele fica à espera e o fim se repete. */
  private finalizarUmaVez(login: LoginAgy): Promise<void> {
    let fim = this.fins.get(login.id);
    if (!fim) {
      fim = this.finalizar(login).finally(() => {
        if (!fs.existsSync(this.pasta(login))) return void this.aConferir.delete(login.id);
        this.aConferir.set(login.id, login);
        this.fins.delete(login.id);
      });
      this.fins.set(login.id, fim);
    }
    return fim;
  }

  private async finalizar(login: LoginAgy): Promise<void> {
    if (login.encerrado) return this.sair(login);
    login.esperou = this.aConferir.has(login.id);
    // o que esperou se compara com o login da conta, que pode ser o arquivo de antes: ele volta primeiro
    if (login.esperou && !this.devolver(login, true)) return;
    if (!login.email && !this.lerPedido(login)) return this.semPedido(login);
    if (login.encerrado) return this.sair(login);
    // o login novo está no arquivo ativo até o de antes voltar, e na pasta dele depois
    const onde = this.temAntes(login) ? PRINCIPAL : this.pasta(login);
    // undefined: o arquivo está lá e não abriu
    const blob = await lerPasta(this.cred, onde).catch(() => undefined);
    if (login.encerrado) return this.sair(login);
    if (blob === undefined) return this.adiar(login, textoDoArquivoMudo(login.email));
    if (!blob || !oauthDe(blob, "agy").accessToken) {
      login.estado = "erro";
      const ultimo = [...login.saida].reverse().find((l) => l.trim()) ?? "";
      login.mensagem = t(`O login do agy não terminou. ${ultimo}`, `The agy sign-in did not finish. ${ultimo}`).trim();
      // quem pediu leu que a conta talvez aparecesse sozinha, ou o agente religou no meio
      if (login.esperou) this.trocador.evento("aviso", `O login do agy de ${login.email} não terminou: entre de novo.`, { login: login.id });
      this.sair(login);
      return this.aoTerminar(login, null);
    }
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
      // com o agente parado, a pessoa pode ter entrado à mão nessa conta
      if (login.esperou) this.trocador.guardarCopiaDaPrincipal(blob);
      this.sair(login);
      return this.aoTerminar(login, null);
    }
    const imp = await this.cadastrar(login, blob);
    if (typeof imp === "string") {
      if (login.encerrado) return this.sair(login);
      if (imp !== "tem mais novo") return this.adiar(login, imp);
      // sem o e-mail no arquivo, que ele é desta conta só o pedido disse: não some sem uma cópia
      if (!declarado && !this.trocador.guardarCopiaDaPrincipal(blob)) return this.adiar(login, textoDoCadastro(login.email));
      login.estado = "ok";
      login.mensagem = t(`${login.email} já entrou de novo no agy depois deste login: ele não faz falta.`, `${login.email} already signed in to agy again after this sign-in: it is not needed.`);
      this.trocador.evento("info", login.mensagem, { login: login.id });
      return this.sair(login);
    }
    // os que esperavam pela mesma conta, de antes deste, não fazem mais falta
    for (const l of this.aConferir.values()) if (l !== login && l.email === login.email && l.iniciadaEm <= login.iniciadaEm) this.sair(l);
    await this.aoTerminar(login, imp.id);
  }

  /**
   * Põe o login na conta. Um texto: não entrou, e por quê. O ciclo do agy pode segurar a vez por minutos: o que decide se ele
   * entra se confere depois dela, porque nesse meio a pessoa cancela, a conta sai no painel ou ganha outro login. Na conta em
   * uso, ele passa a valer na mesma vez, e antes de subir ao cofre: o arquivo de antes, que voltou, é o login velho (0.33.6).
   */
  private cadastrar(login: LoginAgy, blob: Blob): Promise<{ id: string; email: string | null } | "tem mais novo" | string> {
    return this.trocador.geral.com(async () => {
      if (login.esperou) {
        const maisNovo = await this.contaTemMaisNovo(login, blob).catch(() => undefined);
        if (maisNovo === undefined) return textoDoArquivoMudo(login.email);
        if (maisNovo) return "tem mais novo";
      }
      const imp = !login.encerrado && (await this.importar(blob, login).catch(() => null));
      if (!imp) return textoDoCadastro(login.email);
      login.estado = "ok";
      login.conta = imp.id;
      login.mensagem = t(`${imp.email ?? login.email} (conta do agy) conectada.`, `${imp.email ?? login.email} (agy account) connected.`);
      this.trocador.evento("conexao", login.mensagem, { conta: imp.id, login: login.id });
      this.sair(login);
      await this.trocador.valerDaPasta(imp.id, login.esperou ? "esperou" : "agora");
      return imp;
    });
  }

  /** O login acabou e ainda não entrou. Nada dele se perde, e quem estava usando o agy volta à conta de antes já. */
  private async adiar(login: LoginAgy, mensagem: string): Promise<void> {
    this.devolver(login, true);
    if (login.mensagem === mensagem) return;
    login.estado = "erro";
    login.mensagem = mensagem;
    this.trocador.evento("aviso", mensagem, { login: login.id });
    await this.aoTerminar(login, null);
  }

  /**
   * O pedido que estava no disco não abre. Pode ser só agora (no Windows, outro programa com ele aberto): espera alguns minutos.
   * Depois, sem saber que conta era, o login novo não entra, e também não se apaga; sem login nenhum, a pasta sai.
   */
  private async semPedido(login: LoginAgy): Promise<void> {
    if (login.mensagem || this.relogio.agora() - login.iniciadaEm < ILEGIVEL_AVISO_S) return;
    if (!fs.existsSync(this.cred.nome(this.pasta(login)))) return this.sair(login);
    login.mensagem = t(
      "Um login do agy feito neste computador ficou guardado, mas o pedido dele não abre: entre de novo nessa conta.",
      "An agy sign-in made on this computer was kept, but its request does not open: sign in to that account again.",
    );
    this.trocador.evento("erro", login.mensagem, { login: login.id });
    await this.aoTerminar(login, null);
  }

  /** Enquanto este login esperava, a conta ganhou aqui outro emitido depois? Sem as duas validades, não. Erro: o dela não abriu. */
  private async contaTemMaisNovo(login: LoginAgy, blob: Blob): Promise<boolean> {
    const id = this.trocador.contaDoLogin(login.email, login);
    if (!id || this.trocador.estado.contas[id]!.precisaLogin) return false;
    let atual = await lerPasta(this.cred, this.trocador.entradaDe(id));
    // quem entrou à mão em outra conta deixou no arquivo ativo um login que não é o desta: vale o da pasta dela
    if (this.trocador.entradaDe(id) === PRINCIPAL && !(await this.trocador.principalEhDe(id, atual))) atual = await lerPasta(this.cred, this.trocador.estado.contas[id]!.pasta);
    const vence = expiraEmDe(blob, "agy");
    return !!oauthDe(atual, "agy").refreshToken && vence > 0 && expiraEmDe(atual, "agy") > vence;
  }

  /** Nada mais a aproveitar deste login: o de antes volta e a pasta sai. O que não der fica anotado, e se repete. */
  private sair(login: LoginAgy): void {
    login.encerrado = true;
    const pasta = this.pasta(login);
    try {
      if (this.devolver(login)) fs.rmSync(pasta, { recursive: true, force: true });
    } catch {
      // um arquivo preso por outro programa (Windows)
    }
    if (!fs.existsSync(pasta)) return void this.aConferir.delete(login.id);
    this.mapa.set(login.id, login);
    this.aConferir.set(login.id, login);
    try {
      this.anotar(login); // sem isto, depois de religar, um login recusado entraria
    } catch {
      // sem disco, vale a memória até o agente parar
    }
  }

  /**
   * O arquivo de antes volta a ser o ativo. `guardar`: o que está no lugar dele é o login novo, que sai antes para a pasta
   * deste login. Falso: algum dos dois não saiu do lugar, nada foi gravado por cima, e a próxima vez recomeça.
   */
  private devolver(login: LoginAgy, guardar = false): boolean {
    const antes = this.antes(login);
    const ativo = this.cred.nome(PRINCIPAL);
    const novo = this.cred.nome(this.pasta(login));
    if (!this.temAntes(login)) return true;
    try {
      if (guardar && !fs.existsSync(novo) && fs.existsSync(ativo)) mover(ativo, novo);
      if (fs.lstatSync(antes).size) mover(antes, ativo);
      else {
        fs.rmSync(ativo, { force: true });
        fs.rmSync(antes);
      }
    } catch (e) {
      const texto = `Não consegui restaurar o token do agy que estava ativo antes do login de ${login.email}: ${(e as Error).message}; tento de novo a cada minuto`;
      if (!login.preso) this.trocador.evento("erro", texto, { login: login.id });
      login.preso = true;
      return false;
    }
    try {
      if (guardar) fs.chmodSync(novo, 0o600);
    } catch {
      // não havia login novo; e a pasta dele só abre para o dono
    }
    return true;
  }
}
