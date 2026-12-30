// O login guardado (0.32.0, a chave `ceder_dormindo` da nuvem, desligada de fábrica).
//
// O token de renovação gira a cada uso. Um computador que dorme com ele na principal (o login que as sessões leem) o usa
// assim que acorda, antes de o agente falar com a nuvem: se a conta foi para outro computador nesse meio tempo, os dois
// ficam com um login que não renova mais. Por isso, com a chave ligada:
//
// - a principal guarda só o token de acesso; o de renovação fica na pasta da conta, com o agente;
// - com o computador sem uso, o agente renova na pasta: o token que as sessões já viram deixa de valer, e o novo só ele tem;
// - quem renova dali em diante é o agente, que põe na principal só o acesso novo. Renovar cancela na hora o acesso que as
//   sessões usam: o novo vai para lá assim que aparece na pasta, sem esperar o assistente sair (`olhar`, 0.34.1);
// - com o login no cofre e o computador sem uso, o agente levanta a marca na nuvem: "o do cofre é o mais novo, e eu não o
//   giro sem baixar a marca antes". É essa marca que deixa a nuvem passar a conta de um computador fora do ar;
// - para renovar, trocar o login ou devolvê-lo às sessões, o agente primeiro baixa a marca, e só segue com a resposta.
//   Sem resposta, não gira nada (`livre`), nem com a posse que ele lembra ter.
//
// O resto do agente não muda: `CredenciaisGuardadas` mostra a principal com o login inteiro (junta o da pasta) e nunca
// deixa o token de renovação voltar para ela. Com a chave desligada e nada guardado, tudo passa direto.

import {
  comLogin,
  expiraEm,
  hashRenovacaoDe,
  hashToken,
  oauth,
  soLogin,
  temRenovacao,
  type Blob,
} from "./credenciais/blob.js";
import { lerPasta, PRINCIPAL, type Credenciais } from "./credenciais/tipos.js";
import { provedorDe, type ContaLocal, type EstadoLocal } from "./estado.js";
import type { Nuvem } from "./nuvem/tipos.js";
import type { PosseCofre } from "./posse.js";
import { maisNovo } from "./prazo-do-login.js";
import type { ResultadoRenovar, Trocador } from "./troca.js";
import type { Log } from "./util/log.js";
import { Trava } from "./util/trava.js";
import type { Relogio } from "./util/tempo.js";
import { POSSE_S, RENOVAR_ANTES_S, RENOVAR_PASSO_S } from "./config.js";

/** Sem resposta de sessão nenhuma há este tempo, o computador conta como sem uso, e a marca sobe. */
export const OCIOSO_S = 120;
/** O agente renova o login guardado com esta folga (ou com um quarto da validade, a menor): a nuvem pode estar fora. */
export const RENOVAR_GUARDADO_S = 2 * 3600;
/** A renovação que não veio tenta de novo depois disto. */
export const RENOVAR_DE_NOVO_S = 600;
/** Faltando isto para vencer e sem conseguir renovar, o login volta inteiro às sessões, que renovam sozinhas. */
export const DEVOLVER_ANTES_S = 1800;
/** Depois de devolver por falha, espera isto antes de guardar o login da mesma conta de novo. */
export const PAUSA_S = 3600;
/**
 * O agente só começa a guardar depois deste tempo ligado: uma atualização que não sobe volta sozinha à versão de antes em
 * poucos minutos, e a de antes pode não conhecer o login guardado.
 */
export const COMECAR_APOS_S = 600;
/**
 * Sem a nuvem, só gira depois deste tempo seguido sem resposta: quem acaba de acordar ainda está sem rede, e a posse que
 * ele lembra é de antes de dormir.
 */
export const SEM_NUVEM_S = 300;
/** Entre tirar o token da principal e girá-lo: a renovação que uma sessão já tinha começado termina antes. */
export const ESPERA_SESSAO_S = 10;
/**
 * De quanto em quanto o agente olha a pasta enquanto o assistente renova. A sessão recusada tenta de novo em 0,6 s e em
 * 1,8 s (medido no 2.1.358, 27/12/2026), e cai se o acesso novo não estiver na principal até lá.
 */
export const OLHAR_PASTA_MS = 50;
/** Com o login novo na pasta e o assistente já fora, quantas vezes tentar pôr o acesso na principal antes de deixar para a busca. */
const POR_DE_NOVO = 6;
/** Quem esperou mais que isto pela vez de renovar não renova: a posse que ele pediu pode ter vencido. */
export const ESPERA_VEZ_S = 30;
/** Sem login novo em tanto tempo (o servidor de login não responde), as trocas e as leituras não esperam mais pela renovação. */
export const SOLTAR_GERAL_S = 20;
/** Depois disso, de quanto em quanto olhar: no macOS cada olhada abre dois processos, e a pressa já não ajuda. */
const OLHAR_DEPOIS_MS = 500;
/** A nuvem disse que a conta não é mais daqui: de quanto em quanto perguntar de novo. */
const PERGUNTAR_DE_NOVO_S = 30;
/** Sem nada a fazer, a volta seguinte só olha os logins de novo depois disto (cada leitura do chaveiro abre um processo). */
const QUIETO_S = 15;
const LEMBRAR = 30;

/** As respostas da agente_login_guardado (0076) que o agente precisa distinguir. */
export const ERRO_DE_OUTRO = "a conta não é mais deste computador";
export const ERRO_PEDIDO_ANTIGO = "pedido antigo";

export interface LoginGuardado {
  /** A conta (id local) cujo token de renovação está só com o agente. */
  conta: string;
  desde: number;
  /** A marca na nuvem: `talvez` é gravado antes de cada pedido e fica quando a resposta não veio. */
  marca: "baixa" | "talvez" | "de_pe";
  /** A renovação de agora nasceu na pasta: nenhuma sessão a viu. */
  privada: boolean;
  /** Hashes dos acessos que o agente pôs na principal (os últimos): dizem que o login de lá é este. */
  acessos: string[];
  /** Hashes das renovações já giradas: um login com uma delas é velho, venha de onde vier. */
  girados: string[];
  /** O hash da renovação que está no cofre, e a versão do cofre que a marca de pé citou. */
  subida: string | null;
  versao: number | null;
  /** A atribuição da nuvem quando a marca subiu: se ela mudou, a conta pode ter saído e voltado. */
  atribuicao: number | null;
  renovadoEm: number | null;
  /** O número do último pedido de marca: um pedido atrasado na rede não vale mais que o seguinte. */
  ordem: number;
}

const hashR = (b: Blob | null | undefined): string | null => hashRenovacaoDe(b, "claude");

/** O login sem o token de renovação: o que as sessões recebem. */
export function semRenovacao(blob: Blob): Blob {
  const { refreshToken: _fica, ...o } = oauth(blob);
  return { ...blob, claudeAiOauth: o };
}

function lembrar(lista: string[], h: string | null): string[] {
  return h ? [h, ...lista.filter((x) => x !== h)].slice(0, LEMBRAR) : lista;
}

/**
 * As credenciais do Claude com o login guardado: quem lê a principal recebe o login inteiro, e quem grava nela o login da
 * conta guardada grava só o acesso. Um login já girado, ou sem renovação, nunca entra por cima do vivo na pasta.
 */
export class CredenciaisGuardadas implements Credenciais {
  constructor(
    readonly bruta: Credenciais,
    private estado: () => Pick<EstadoLocal, "contas" | "guardado">,
  ) {}

  get tipo(): Credenciais["tipo"] {
    return this.bruta.tipo;
  }

  nome(entrada: string): string {
    return this.bruta.nome(entrada);
  }

  apagar(entrada: string): Promise<void> {
    return this.bruta.apagar(entrada);
  }

  async recolher(entrada: string): Promise<void> {
    await this.bruta.recolher?.(entrada);
  }

  private pasta(): string | null {
    const g = this.estado().guardado;
    return g ? (this.estado().contas[g.conta]?.pasta ?? null) : null;
  }

  async ler(entrada: string): Promise<Blob | null> {
    const lido = await this.bruta.ler(entrada);
    return entrada === PRINCIPAL ? this.juntar(lido, (e) => this.bruta.ler(e)) : lido;
  }

  async lerEstrito(entrada: string): Promise<Blob | null> {
    const estrita = (e: string) => (this.bruta.lerEstrito ? this.bruta.lerEstrito(e) : this.bruta.ler(e));
    const lido = await estrita(entrada);
    return entrada === PRINCIPAL ? this.juntar(lido, estrita) : lido;
  }

  private async juntar(lido: Blob | null, ler: (entrada: string) => Promise<Blob | null>): Promise<Blob | null> {
    const g = this.estado().guardado;
    const pasta = this.pasta();
    const h = hashToken(lido);
    if (!g || !pasta || !lido || !h || temRenovacao(lido)) return lido;
    const guardado = await ler(pasta);
    if (!temRenovacao(guardado)) return lido;
    // o mesmo acesso: só falta a renovação (a validade é a da principal: a da pasta é adiantada enquanto ele renova)
    if (h === hashToken(guardado)) {
      return { ...lido, claudeAiOauth: { ...oauth(lido), refreshToken: oauth(guardado).refreshToken } };
    }
    // renovado na pasta, e o acesso novo ainda não chegou à principal
    return g.acessos.includes(h) ? comLogin(lido, soLogin(guardado)) : lido;
  }

  async gravar(entrada: string, blob: Blob): Promise<void> {
    const g = this.estado().guardado;
    const pasta = this.pasta();
    if (!g || !pasta || (entrada !== PRINCIPAL && entrada !== pasta)) return this.bruta.gravar(entrada, blob);
    const guardado = await lerPasta(this.bruta, pasta);
    const h = hashR(blob);
    const velho = h !== null && g.girados.includes(h);
    const vivo = temRenovacao(guardado) && !g.girados.includes(hashR(guardado)!);
    if (entrada === pasta) return this.bruta.gravar(pasta, vivo && (h === null || velho) ? comLogin(blob, soLogin(guardado)) : blob);
    if (h === null || (!velho && h !== hashR(guardado))) return this.bruta.gravar(PRINCIPAL, blob); // o login de outra conta
    const login = velho && temRenovacao(guardado) ? comLogin(blob, soLogin(guardado)) : blob;
    g.acessos = lembrar(g.acessos, hashToken(login));
    return this.bruta.gravar(PRINCIPAL, semRenovacao(login));
  }
}

export interface DepsGuarda {
  estado: () => EstadoLocal;
  /** As credenciais sem o login guardado junto: o que está de verdade em cada entrada. */
  bruta: Credenciais;
  trocador: Trocador;
  posse: PosseCofre | null;
  /** Null: este computador saiu da instalação, e ninguém recebe a conta daqui. */
  nuvem: Nuvem | null;
  relogio: Relogio;
  log: Log;
  salvar: () => void;
  /** Há quantos segundos nenhuma sessão daqui responde, até onde o agente já leu; null enquanto não se sabe. */
  semResposta: () => number | null;
}

type Baixou = "ok" | "de_outro" | "sem_resposta";
/**
 * O que ficou com as sessões: `inteiro`, o login com o token de renovação; `outro`, nada foi gravado, porque o assistente
 * está sem login ou com um que não é o que o agente pôs lá (a conferência de sempre cuida dele).
 */
type Devolveu = "inteiro" | "outro";

/** A trava geral, na mão de quem renova. `desde`: quando a pediu e, com ela, quando começou a renovar. */
interface Mao {
  presa: boolean;
  desde: number;
  soltar: () => void;
}

export class GuardaDoLogin {
  private trava = new Trava();
  /** Devolvido a pedido: não guarda de novo antes disto. */
  private pausaAte = 0;
  /** A conta devolvida por falha, e até quando não guardar o login dela. */
  private falhou: { conta: string; ate: number } | null = null;
  private readonly ligadoEm: number;
  private renovarEm = 0;
  private levantarEm = 0;
  private perguntarEm = 0;
  private guardadoEm = 0;
  private quietoAte = 0;
  /** Desde quando a nuvem não responde, com o computador acordado; null com ela respondendo. */
  private semNuvemDesde: number | null = null;
  private ultimaVolta = 0;
  private deOutro = false;
  /** A conta que esta guarda está renovando agora, com o `podeGirar` já conferido. */
  girando: string | null = null;
  private erroAvisado: string | null = null;
  /** A conta cujo login daqui não se conferiu com o do cofre (avisada no registro uma vez por episódio). */
  private semConferir: string | null = null;

  constructor(private d: DepsGuarda) {
    this.ligadoEm = d.relogio.agora();
  }

  private get atual(): LoginGuardado | null {
    return this.d.estado().guardado ?? null;
  }

  private agora(): number {
    return this.d.relogio.agora();
  }

  /** O agente pode girar o login desta conta? Com a marca de pé, ou na dúvida, não: o do cofre pode estar com outro. */
  livre(id: string): boolean {
    const g = this.atual;
    return !g || g.conta !== id || g.marca === "baixa";
  }

  /**
   * O login desta conta já está no cofre, e a marca o cita? Quem desliga não o sobe de novo: a versão do cofre andaria, e a
   * marca deixaria de valer justo quando o computador vai ficar fora do ar.
   */
  jaSubiu(id: string): boolean {
    const g = this.atual;
    return !!g && g.conta === id && g.marca !== "baixa" && g.subida !== null && !this.posse.renovadas.has(id);
  }

  private get posse(): PosseCofre {
    return this.d.posse!;
  }

  private ligada(c: ContaLocal | undefined): c is ContaLocal {
    return (
      this.d.estado().config.cederDormindo === true && !!this.d.posse && !!this.d.nuvem?.loginGuardado && !!c?.contaId && !c.proprio && !c.precisaLogin &&
      provedorDe(c) === "claude" && !this.d.trocador.trilhaDe(c.id)
    );
  }

  /** A conta que acabou de entrar conta como em uso: as sessões que esperavam por ela estão voltando, e nenhuma respondeu ainda. */
  private emUso(): boolean {
    const s = this.d.semResposta();
    const daTroca = this.agora() - (this.d.estado().trocadaEm || 0);
    return s === null || s < OCIOSO_S || (daTroca >= 0 && daTroca < OCIOSO_S);
  }

  /**
   * Uma volta, no fim de cada busca: acerta a principal, a pasta, o cofre e a marca com o que a chave pede. Cada volta
   * parte do que está gravado, então uma queda em qualquer ponto continua na seguinte. `online`: a nuvem respondeu nesta
   * busca.
   */
  passo(online: boolean): Promise<void> {
    return this.trava.com(async () => {
      try {
        await this.passoDentro(online);
        this.erroAvisado = null;
      } catch (e) {
        const msg = (e as Error).message;
        if (this.erroAvisado !== msg) this.d.log.erro(`login guardado: ${msg}; tento de novo na próxima busca`);
        this.erroAvisado = msg;
      }
    });
  }

  private async passoDentro(online: boolean): Promise<void> {
    const e = this.d.estado();
    const g = this.atual;
    const agora = this.agora();
    if (online) this.semNuvemDesde = null;
    else if (this.semNuvemDesde === null || agora - this.ultimaVolta > POSSE_S) this.semNuvemDesde = agora;
    this.ultimaVolta = agora;
    if (g && g.conta !== e.ativa) return this.trocou(g, online);
    const c = e.ativa ? e.contas[e.ativa] : undefined;
    if (!g) {
      if (!this.ligada(c) || !online || agora < this.pausaAte || agora - this.ligadoEm < COMECAR_APOS_S) return;
      if (this.falhou?.conta === c.id && agora < this.falhou.ate) return;
      return this.comecar(c);
    }
    if (!this.ligada(c)) return void (await this.desfazer(g, online, online && e.config.cederDormindo !== true));
    return this.cuidar(g, c, online);
  }

  /**
   * Devolve o login inteiro às sessões e fica sem guardar por `segundos`: antes de desinstalar ou de voltar a uma versão
   * que não conhece o login guardado. `nada`: não havia o que devolver; `segue`: a nuvem não confirmou, e ele continua
   * guardado.
   */
  async devolver(segundos: number): Promise<Devolveu | "nada" | "segue"> {
    return this.trava.com(async () => {
      this.pausaAte = this.agora() + segundos;
      this.perguntarEm = 0;
      this.quietoAte = 0;
      const g = this.atual;
      if (!g) return "nada";
      const r = g.conta === this.d.estado().ativa ? await this.desfazer(g, true, false) : await this.trocou(g, true);
      return this.atual ? "segue" : (r ?? "nada");
    });
  }

  /**
   * O Entrar terminou nesta conta. Fora da instalação não há a quem perguntar se ela foi para outro computador, mas o login
   * novo é outro, e ninguém o recebeu pelo cofre: vai inteiro às sessões.
   */
  entrou(id: string): Promise<void> {
    return this.trava.com(async () => {
      const g = this.atual;
      const c = this.d.estado().contas[id];
      if (this.d.nuvem || !g || g.conta !== id || !c) return;
      const como = await this.devolverAsSessoes(g, c);
      this.esquecer();
      this.dizer(c, como);
    });
  }

  /** Fim deste login guardado. As esperas eram dele: a conta seguinte começa do zero. */
  private esquecer(): void {
    delete this.d.estado().guardado;
    this.deOutro = false;
    this.renovarEm = this.levantarEm = this.perguntarEm = this.quietoAte = this.guardadoEm = 0;
    this.d.salvar();
  }

  private async comecar(c: ContaLocal): Promise<void> {
    if (!this.posse.temPosseDeUso(c.id)) return;
    const principal = await this.principal();
    if (temRenovacao(principal)) {
      if (!(await this.d.trocador.principalEhDe(c.id, principal))) return;
    } else {
      // sem renovação: só quando é o login que este agente tinha guardado, e o estado dele se perdeu
      const pasta = await this.naPasta(c);
      if (!temRenovacao(pasta) || hashToken(principal) === null || hashToken(principal) !== hashToken(pasta)) return;
    }
    const g: LoginGuardado = {
      conta: c.id, desde: this.agora(), marca: "talvez", privada: false, acessos: lembrar([], hashToken(principal)), girados: [],
      subida: null, versao: null, atribuicao: null, renovadoEm: null, ordem: 0,
    };
    // com o login inteiro na principal, é ela a fonte, e não o cofre: só a marca precisa estar baixa
    if ((await this.baixar(g, c, !temRenovacao(principal))) !== "ok") return;
    this.d.estado().guardado = g;
    this.d.salvar();
    this.d.log.info(`o token de renovação de ${c.email} passa a ficar com o agente (ceder a conta com o computador fora do ar está ligado)`);
    return this.cuidar(g, c, true);
  }

  private async cuidar(g: LoginGuardado, c: ContaLocal, online: boolean): Promise<void> {
    const t = this.agora();
    const uso = this.emUso();
    const atribuicao = this.d.estado().nuvem.atribuicaoVersao;
    // a nuvem mexeu na conta deste computador depois da marca (saiu e voltou, por exemplo): a marca de lá já caiu
    if (g.marca === "de_pe" && g.atribuicao !== atribuicao) Object.assign(g, { marca: "talvez", subida: null });
    else if (t < this.quietoAte && !(uso && g.marca !== "baixa")) return;
    let principal = await this.principal();
    // undefined: a pasta não respondeu, e ninguém sabe o que falta. A marca baixa, e a leitura seguinte é que para a volta.
    let pasta = await this.naPasta(c).catch(() => undefined);
    const chegou = temRenovacao(principal);
    const falta = chegou || uso || pasta === undefined || this.falta(g, c, pasta, t, uso);
    if (g.marca !== "baixa" && falta) {
      if (!online || t < this.perguntarEm) return;
      if ((await this.baixar(g, c, true)) !== "ok") return;
      pasta = await this.naPasta(c);
    }
    if (chegou) {
      if (!(await this.guardar(g, c))) return;
      pasta = await this.naPasta(c);
    } else await this.publicar(g, c);
    if (pasta === undefined) pasta = await this.naPasta(c);
    if (this.precisaRenovar(g, pasta, t, uso)) {
      if (t < this.renovarEm || t - this.guardadoEm < ESPERA_SESSAO_S) return;
      if (!(await this.podeGirar(g, c, online, t))) return;
      pasta = await this.naPasta(c);
      // o login do cofre, mais novo, pode ter acabado de entrar
      if (this.precisaRenovar(g, pasta, t, uso) && !(await this.renovar(g, c, t))) return;
      pasta = await this.naPasta(c);
    }
    if (!online) return;
    if (this.precisaSubir(g, c, pasta)) {
      const h = hashR(pasta);
      if (!(await this.posse.devolver(c.id).catch(() => false))) return;
      if (hashR(await this.naPasta(c)) !== h) return;
      g.subida = h;
      this.d.salvar();
    }
    principal = await this.principal();
    if (temRenovacao(principal) || this.falta(g, c, pasta, t, uso)) return;
    if (uso || (g.marca === "de_pe" && g.versao === c.versaoCofre)) {
      this.quietoAte = t + QUIETO_S;
      return;
    }
    if (t < this.levantarEm || c.versaoCofre === null || !this.posse.temPosseDeUso(c.id)) return;
    // o programa que renovou ainda roda, com o token na mão: a marca sobe numa volta seguinte, sem prender esta
    if (this.d.trocador.travaConta(c.id).ocupada) return;
    // o agente acabou de religar: um programa que ele tinha posto a renovar pode estar vivo, e ninguém daqui o vê. Se a marca
    // deste login já tinha subido, ele já tinha saído.
    const ligado = t - this.ligadoEm;
    if (g.versao !== c.versaoCofre && ligado >= 0 && ligado < RENOVAR_PASSO_S + 60) return;
    await this.levantar(g, c, atribuicao);
  }

  /** Há o que fazer com a marca baixa? (renovar ou subir ao cofre) */
  private falta(g: LoginGuardado, c: ContaLocal, pasta: Blob | null, t: number, uso: boolean): boolean {
    return (!g.privada && !uso) || this.precisaRenovar(g, pasta, t, uso) || this.precisaSubir(g, c, pasta);
  }

  /**
   * O login que as sessões já viram gira antes de a marca subir, e ela só sobe sem uso: até lá, renovar só cortaria o acesso
   * delas no meio do trabalho, a cada troca de conta (0.34.1). Perto de vencer ou recusado, gira com o computador em uso.
   */
  private precisaRenovar(g: LoginGuardado, pasta: Blob | null, t: number, uso: boolean): boolean {
    if (!temRenovacao(pasta)) return false;
    if (!g.privada && !uso) return true;
    const vence = expiraEm(pasta);
    const vida = g.renovadoEm ? vence - g.renovadoEm : Infinity;
    if (vence - t < Math.min(RENOVAR_GUARDADO_S, vida / 4)) return true;
    // recusado dentro da validade: as sessões não têm mais como renovar sozinhas
    return this.d.trocador.acessoRecusado(g.conta) && t - (g.renovadoEm ?? 0) > PAUSA_S;
  }

  private precisaSubir(g: LoginGuardado, c: ContaLocal, pasta: Blob | null): boolean {
    return g.subida !== hashR(pasta) || this.posse.renovadas.has(c.id);
  }

  /** A principal de verdade, com leitura estrita: um chaveiro que não respondeu não é uma principal vazia. */
  private principal(): Promise<Blob | null> {
    return this.d.bruta.lerEstrito ? this.d.bruta.lerEstrito(PRINCIPAL) : this.d.bruta.ler(PRINCIPAL);
  }

  /** O login na pasta da conta. Sem resposta, é erro: a volta para, e a busca seguinte tenta de novo (0.33.2). */
  private naPasta(c: ContaLocal): Promise<Blob | null> {
    return lerPasta(this.d.bruta, c.pasta);
  }

  // ------------------------------------------------------------------------------------------------ marca

  /** O número de um pedido novo: maior que os de antes, também depois de um relógio acertado para trás. */
  private proximaOrdem(g: LoginGuardado): number {
    g.ordem = Math.max(g.ordem + 1, this.d.relogio.agoraMs());
    this.d.salvar();
    return g.ordem;
  }

  private async pedir(g: LoginGuardado, c: ContaLocal, guardado: boolean) {
    const pedir = () => this.d.nuvem!.loginGuardado!(c.contaId!, c.versaoCofre ?? 0, guardado, this.proximaOrdem(g));
    const r = await pedir();
    if (r.erro !== ERRO_PEDIDO_ANTIGO || r.ordem === null) return r;
    g.ordem = Math.max(g.ordem, r.ordem);
    return pedir();
  }

  /**
   * Baixa a marca e espera a nuvem confirmar que a conta ainda é daqui. Se ela passou por outro computador enquanto este
   * estava fora do ar (a versão do cofre andou), o login de lá entra na pasta antes: o daqui já não renova.
   */
  private async baixar(g: LoginGuardado, c: ContaLocal, conferirCofre: boolean): Promise<Baixou> {
    const r = await this.pedir(g, c, false).catch(() => null);
    if (!r || r.erro === ERRO_PEDIDO_ANTIGO) return "sem_resposta";
    // o login próprio é só deste computador: ninguém o recebeu pelo cofre comum
    if (!c.proprio && (!r.ok || (conferirCofre && r.versao !== c.versaoCofre))) {
      const p = await this.retomar(g, c, r.ok);
      if (p !== "ok") return p;
    }
    if (this.deOutro) this.d.log.info(`${c.email} voltou a ser deste computador`);
    this.deOutro = false;
    g.marca = "baixa";
    this.d.salvar();
    return "ok";
  }

  /**
   * Logo antes de girar. Com a nuvem, pede a posse agora e confere o cofre. Sem ela, só se a posse ainda valia quando a
   * nuvem parou de responder, com o computador acordado desde então: é o login das sessões que ficaria sem renovar. Quem
   * dormiu e acordou sem a nuvem não gira: a conta pode ter sido dada a outro computador nesse tempo (0.33.0).
   */
  private async podeGirar(g: LoginGuardado, c: ContaLocal, online: boolean, t: number): Promise<boolean> {
    const daqui = this.d.estado().nuvem.atribuicaoConta === c.contaId;
    const desde = this.semNuvemDesde;
    if (!online) return daqui && desde !== null && this.posse.valiaEm(c.id, desde) && t - desde >= SEM_NUVEM_S;
    if ((await this.retomar(g, c, daqui)) === "ok") return true;
    this.renovarEm = t + PERGUNTAR_DE_NOVO_S;
    return false;
  }

  /** Só com a posse na mão e o login do cofre: sem isso, a conta fica como está, e nada aqui a renova. */
  private async retomar(g: LoginGuardado, c: ContaLocal, daqui: boolean): Promise<Baixou> {
    // sem conta nenhuma atribuída, este computador espera a nuvem mandar uma: segurar esta a tiraria de quem precisa
    if (daqui || this.d.estado().nuvem.atribuicaoConta) {
      const motivo = daqui ? "uso" : "renovacao";
      const pedidaEm = this.agora();
      const p = await this.d.nuvem!.pegarPosse(c.contaId!, motivo, POSSE_S).catch(() => null);
      if (!p) return "sem_resposta";
      if (p.ok) {
        this.posse.naMao(c.id, motivo, pedidaEm);
        let antes: string | null;
        try {
          antes = hashR(await this.naPasta(c));
          await this.posse.sincronizar(c.id, p.cofre, true);
        } catch (e) {
          // Sem comparar os dois logins, nada se gira e nada sobe: vale como a nuvem não ter respondido, e a volta seguinte
          // pergunta de novo. A posse lembrada sai, para ninguém devolver a cópia que não se conferiu (0.33.2).
          await this.posse.soltarSemSubir(c.id);
          if (this.semConferir !== c.id) this.d.log.erro(`login guardado: ${(e as Error).message}; tento de novo na próxima busca`);
          this.semConferir = c.id;
          return "sem_resposta";
        }
        this.semConferir = null;
        if (!p.cofre || c.versaoCofre === p.cofre.versao || this.posse.renovadas.has(c.id)) {
          if (hashR(await this.naPasta(c)) !== antes) {
            g.girados = lembrar(g.girados, antes);
            Object.assign(g, { privada: false, subida: null });
          }
          return "ok";
        }
      }
    }
    if (!this.deOutro) this.d.log.info(`${c.email} foi para outro computador enquanto este estava fora do ar: não renovo o login dela aqui`);
    this.deOutro = true;
    this.foiEmbora(c.id);
    return "de_outro";
  }

  /** A conta não é mais daqui: a posse que ele lembra é de antes de sair do ar, e quem precisar da conta pede outra. */
  private foiEmbora(id: string): void {
    this.posse.posses.delete(id);
    this.perguntarEm = this.agora() + PERGUNTAR_DE_NOVO_S;
  }

  private levantar(g: LoginGuardado, c: ContaLocal, atribuicao: number): Promise<void> {
    // com a trava da conta: uma renovação em andamento (o Corrigir, a troca) termina antes, e a seguinte já vê a marca
    return this.d.trocador.travaConta(c.id).com(async () => {
      if (this.atual !== g || this.posse.renovadas.has(c.id)) return;
      if (hashR(await this.naPasta(c)) !== g.subida || temRenovacao(await this.principal())) return;
      g.marca = "talvez";
      Object.assign(g, { versao: c.versaoCofre, atribuicao });
      this.d.salvar();
      const r = await this.pedir(g, c, true).catch(() => null);
      if (r?.ok) g.marca = "de_pe";
      else if (r?.erro === ERRO_DE_OUTRO) this.foiEmbora(c.id);
      else if (r && r.versao !== null && r.versao !== c.versaoCofre) g.subida = null; // outro login no cofre: a volta seguinte o confere antes
      else if (r && r.erro !== ERRO_PEDIDO_ANTIGO) {
        // recusada pela nuvem: com resposta, os dois lados sabem que ela está baixa
        g.marca = "baixa";
        this.levantarEm = this.agora() + 60;
        if (r.erro === "sem posse") this.posse.posses.delete(c.id);
      }
      this.d.salvar();
    });
  }

  // ------------------------------------------------------------------------------------------------ principal e pasta

  /** O login inteiro que está na principal vai para a pasta, e a principal fica só com o acesso. */
  private async guardar(g: LoginGuardado, c: ContaLocal): Promise<boolean> {
    const t = this.d.trocador;
    // esperar o programa que renovou com a `geral` na mão pararia as trocas até ele sair: fica para a volta seguinte
    if (t.travaConta(c.id).ocupada) return false;
    return t.geral.com(() =>
      t.travaConta(c.id).com(async () => {
        if (this.d.estado().ativa !== c.id) return false;
        const principal = await this.principal();
        if (!principal || !temRenovacao(principal)) return true;
        const h = hashR(principal)!;
        const pasta = await this.naPasta(c);
        let login = pasta;
        if (!g.girados.includes(h) || !temRenovacao(pasta)) {
          if (!(await t.principalEhDe(c.id, principal))) return false; // alguém entrou em outra conta: a conferência resolve
          if (h === hashR(pasta) || !temRenovacao(pasta) || maisNovo(principal, pasta, "claude") >= 0 || g.girados.includes(hashR(pasta)!)) {
            await this.d.bruta.gravar(c.pasta, comLogin(pasta, soLogin(principal)));
            login = principal;
            Object.assign(g, { privada: false, subida: null });
          } else t.guardarCopiaDaPrincipal(principal);
        }
        // de novo, logo antes de gravar: uma sessão pode ter renovado ou entrado em outra conta enquanto isso
        const agora = await this.principal();
        if (!agora || hashR(agora) !== h || hashToken(agora) !== hashToken(principal)) return false;
        g.acessos = lembrar(g.acessos, hashToken(login));
        this.guardadoEm = this.agora();
        this.d.salvar();
        await this.d.bruta.gravar(PRINCIPAL, semRenovacao(comLogin(agora, soLogin(login))));
        return true;
      }),
    );
  }

  /**
   * O acesso renovado na pasta chega à principal. Só por cima de um acesso que o agente pôs lá; o que já é o da pasta entra
   * na lista (o estado pode ter voltado de uma cópia de antes dele), e o seguinte chega por cima.
   */
  private publicar(g: LoginGuardado, c: ContaLocal): Promise<void> {
    return this.d.trocador.geral.com(async () => this.porAcesso(g, c, await this.principal(), await this.naPasta(c)));
  }

  /** O que `publicar` faz, com os dois logins já lidos. Chamar com `geral`. */
  private async porAcesso(g: LoginGuardado, c: ContaLocal, principal: Blob | null, pasta: Blob | null): Promise<void> {
    if (this.d.estado().ativa !== c.id) return;
    const h = hashToken(principal);
    if (!principal || !h || temRenovacao(principal) || !temRenovacao(pasta)) return;
    if (h === hashToken(pasta)) {
      if (g.acessos.includes(h)) return;
      g.acessos = lembrar(g.acessos, h);
      return this.d.salvar();
    }
    if (!g.acessos.includes(h)) return;
    g.acessos = lembrar(g.acessos, hashToken(pasta));
    this.d.salvar();
    await this.d.bruta.gravar(PRINCIPAL, semRenovacao(comLogin(principal, soLogin(pasta!))));
  }

  /**
   * Enquanto o assistente renova: o acesso das sessões morre no meio, e o novo vai para a principal na primeira olhada em que
   * ele está na pasta. As duas entradas se leem juntas, para a gravação sair logo depois. Chamar com `geral`, que ela solta
   * quando o login demora: dali em diante quem leva o acesso é o `publicar`, porque pedir a `geral` com a trava da conta na
   * mão seria a ordem trocada.
   */
  private async olhar(g: LoginGuardado, c: ContaLocal, antes: Blob | null, acabou: () => boolean, mao: Mao): Promise<boolean> {
    let nasceu = false;
    for (let tentativas = 0; ; ) {
      const ultima = acabou(); // antes de ler: o que ele gravou ao sair ainda entra nesta olhada
      const calado = (): undefined => undefined;
      const [pasta, principal] = await Promise.all([this.naPasta(c).catch(calado), this.principal().catch(calado)]);
      if (pasta && this.ehNovo(pasta, antes)) {
        if (!mao.presa) return true;
        nasceu = true;
        if (principal !== undefined && (await this.porAcesso(g, c, principal, pasta).then(() => true, () => false))) return true;
      }
      if (ultima && (!nasceu || ++tentativas >= POR_DE_NOVO)) return nasceu;
      if (mao.presa && this.agora() - mao.desde > SOLTAR_GERAL_S) mao.soltar();
      await this.d.relogio.dormir(mao.presa ? OLHAR_PASTA_MS : OLHAR_DEPOIS_MS);
    }
  }

  /** Um login que vale, e não o de antes regravado nem o que o assistente esvazia na recusa. */
  private ehNovo(pasta: Blob, antes: Blob | null): boolean {
    return temRenovacao(pasta) && hashToken(pasta) !== null && hashR(pasta) !== hashR(antes) && expiraEm(pasta) > this.agora() + RENOVAR_ANTES_S;
  }

  private async renovar(g: LoginGuardado, c: ContaLocal, t: number): Promise<boolean> {
    let h: string | null = null;
    let girou: Promise<ResultadoRenovar> = Promise.resolve("bloqueado");
    const mao: Mao = { presa: true, desde: this.agora(), soltar: () => undefined };
    const soltou = new Promise<void>((r) => {
      mao.soltar = () => {
        mao.presa = false;
        r();
      };
    });
    // `geral` até o acesso novo chegar às sessões: uma troca ou uma conferência com a API no meio as deixaria sem ele
    await this.d.trocador.geral.com(async () => {
      if (this.d.estado().ativa !== c.id || this.agora() - mao.desde > ESPERA_VEZ_S || this.d.trocador.travaConta(c.id).ocupada) return;
      mao.desde = this.agora();
      const pasta = await this.naPasta(c);
      h = hashR(pasta);
      // antes de girar: quem ainda tiver o de agora na memória já não o grava por cima do novo
      g.girados = lembrar(g.girados, h);
      this.d.salvar();
      this.girando = c.id;
      girou = this.d.trocador.renovarGuardado(c.id, (acabou) => this.olhar(g, c, pasta, acabou, mao)).finally(() => (this.girando = null));
      await Promise.race([girou, soltou]);
    });
    const r = await girou;
    if (r === true) {
      Object.assign(g, { privada: true, renovadoEm: t });
      this.renovarEm = 0;
      this.d.salvar();
      await this.publicar(g, c);
      // o Trocador vê o acesso novo já: senão a conferência seguinte o acharia renovado, e ele subiria outra vez
      await this.d.trocador.conferirPrincipal();
      return true;
    }
    g.girados = g.girados.filter((x) => x !== h);
    this.d.salvar();
    await this.naoRenovou(g, c, r, t);
    return false;
  }

  private async naoRenovou(g: LoginGuardado, c: ContaLocal, r: ResultadoRenovar, t: number): Promise<void> {
    if (temRenovacao(await this.principal())) return; // uma sessão acabou de renovar: o login dela entra na próxima volta
    if (r === "bloqueado") {
      this.renovarEm = t + 60;
      return;
    }
    const falta = expiraEm(await this.naPasta(c)) - t;
    if (r !== false && falta >= DEVOLVER_ANTES_S) {
      this.renovarEm = t + RENOVAR_DE_NOVO_S;
      return;
    }
    this.d.log.erro(`o agente não conseguiu renovar o login guardado de ${c.email}: ele deixa de ser guardado por uma hora`);
    const como = await this.devolverAsSessoes(g, c);
    this.falhou = { conta: c.id, ate: t + PAUSA_S };
    this.esquecer();
    this.dizer(c, como);
  }

  // ------------------------------------------------------------------------------------------------ desfazer

  /** A conta em uso mudou: o login inteiro da que saiu já está na pasta dela, como o de qualquer conta parada. */
  private async trocou(g: LoginGuardado, online: boolean): Promise<void> {
    const c = this.d.estado().contas[g.conta];
    if (c && g.marca !== "baixa") {
      if (!online || !this.d.nuvem) return; // sem a resposta da nuvem, ninguém a gira
      const r = await this.pedir(g, c, false).catch(() => null);
      if (!r || r.erro === ERRO_PEDIDO_ANTIGO) return;
      // a posse que ele lembra pode ser de antes de sair do ar: quem precisar da conta pede outra e vê o cofre
      if (!c.proprio) this.posse.posses.delete(c.id);
    }
    this.esquecer();
  }

  /**
   * A chave foi desligada (ou a conta passou a usar o login próprio): as sessões voltam a ter o login inteiro.
   * `chaveDesligada`: a nuvem acabou de dizer, nesta busca, que ela está desligada.
   */
  private async desfazer(g: LoginGuardado, online: boolean, chaveDesligada: boolean): Promise<Devolveu | undefined> {
    const c = this.d.estado().contas[g.conta];
    if (!c) return void this.esquecer();
    if (g.marca !== "baixa" && !this.d.nuvem) {
      // sem ninguém a quem perguntar se a conta foi para outro computador: só quem entrar de novo desfaz
      if (!temRenovacao(await this.principal())) return;
    } else if (g.marca !== "baixa" && !(chaveDesligada && this.semCessao(g, c))) {
      if (!online || this.agora() < this.perguntarEm) return;
      if ((await this.baixar(g, c, true)) !== "ok") return;
    }
    const como = await this.devolverAsSessoes(g, c);
    this.esquecer();
    this.dizer(c, como);
    return como;
  }

  /**
   * Com a chave desligada, a nuvem já apagou as marcas e não cede mais nada (0076). Se a atribuição daqui é a mesma de
   * quando a marca subiu, também não cedeu antes: desligar não depende da função nova.
   */
  private semCessao(g: LoginGuardado, c: ContaLocal): boolean {
    const n = this.d.estado().nuvem;
    return g.atribuicao !== null && g.atribuicao === n.atribuicaoVersao && n.atribuicaoConta === c.contaId;
  }

  private dizer(c: ContaLocal, como: Devolveu): void {
    this.d.log.info(como === "inteiro"
      ? `o login de ${c.email} voltou inteiro às sessões`
      : `o assistente está sem o login que o agente pôs para ${c.email}: ficou como estava, e o login inteiro dela segue na pasta da conta`);
  }

  private devolverAsSessoes(g: LoginGuardado, c: ContaLocal): Promise<Devolveu> {
    return this.d.trocador.geral.com(async () => {
      const principal = await this.principal();
      const pasta = await this.naPasta(c);
      const h = hashToken(principal);
      if (temRenovacao(principal)) return "inteiro";
      if (this.d.estado().ativa !== c.id || !principal || !h || !temRenovacao(pasta)) return "outro";
      if (h !== hashToken(pasta) && !g.acessos.includes(h)) return "outro";
      await this.d.bruta.gravar(PRINCIPAL, comLogin(principal, soLogin(pasta!)));
      return "inteiro";
    });
  }
}
