// Posse das contas (uma conta, um computador de cada vez) e o vaivém com o cofre cifrado.
//
// O token de renovação gira a cada uso: dois computadores com a mesma cópia queimam o login um do outro. Por isso:
// - só quem tem a posse usa ou renova a conta; a nuvem renova as posses de uso deste computador a cada `agente_ola`;
// - ao pegar a posse, a cópia do cofre entra no lugar da local quando é mais nova;
// - antes de soltar, o login mais novo vai cifrado ao cofre, e só então a posse é solta;
// - a conta em uso também sobe ao cofre quando as sessões a renovam (se este computador cair, o próximo pega um
//   login ainda válido, e não uma cópia já girada).
//
// Dado associado do cofre: `conta_id|versao`, com a versão NOVA (anterior + 1), que o banco grava exatamente assim.
// No registro (`agente_registrar_conta`) o agente ainda não sabe o conta_id nem a versão: cifra com
// `<email>|registro` e, assim que a nuvem responde, regrava com `conta_id|versao` (posse curta + devolver).
//
// Login próprio (0.28.0, `ContaLocal.proprio`): o "Entrar neste computador" de uma conta que outro computador também
// usa. O login nasce aqui e fica aqui: a conta nunca pega a posse, a cópia do cofre comum nunca entra na pasta dela e
// a cópia daqui nunca vai ao cofre comum. A cópia cifrada vai só ao cofre próprio (conta, computador), com o dado
// associado `proprio|conta_id|computador_id|versao`. Toda saída para a nuvem passa por `devolver`, `com`,
// `processarSaida`, `subirAtivaSePreciso` e `registrarNaNuvem`: cada um desvia para o cofre próprio.

import * as path from "node:path";
import { aadConta, aadProprio, aadRegistro, cifrarLoginDe, decifrarLoginDe } from "./cofre/cifra.js";
import {
  comLoginDe,
  expiraEmDe,
  hashRenovacaoDe,
  hashTokenDe,
  oauth,
  oauthDe,
  type Blob,
  type Provedor,
} from "./credenciais/blob.js";
import { lerPasta, type Credenciais } from "./credenciais/tipos.js";
import { provedorDe, type ContaLocal, type EstadoLocal } from "./estado.js";
import type { CofreNuvem, MotivoPosse, Nuvem } from "./nuvem/tipos.js";
import { feitoDepois, fimDoLogin, maisNovo } from "./prazo-do-login.js";
import type { Trocador } from "./troca.js";
import type { Log } from "./util/log.js";
import { noPrazo } from "./util/prazo.js";
import { epochParaIso, type Relogio } from "./util/tempo.js";
import type { ClaudeJson } from "./claudejson.js";
import { POSSE_CURTA_S, POSSE_S } from "./config.js";

/** Diferença no vencimento que separa dois logins: menor que isto é o mesmo, com o horário arredondado. */
const FOLGA_VENCE_S = 60;

/** A recusa do registro de um login de conta que outro computador usa, como a nuvem a escreve. */
const COM_OUTRO = "conta com outro computador agora; tente de novo em instantes";

/** A conta em uso que a nuvem já trocou por outra: de quanto em quanto pedir a posse de novo (ela vale 2 minutos). */
export const SEGURAR_S = 45;
/** Conta que saiu de uso e o cofre ainda não aceitou (outro computador está com ela): de quanto em quanto tentar. */
export const SAIDA_DE_NOVO_S = 300;
/**
 * Conta presa na saída há mais que isto deixa de segurar o momento calmo (atualização, publicação, conferência do
 * assistente). Ela segue na lista, tentando; no reinício, o login dela fica na pasta e a próxima posse sobe a cópia mais
 * nova. Antes, uma saída presa segurava a atualização para sempre (27/11/2026).
 */
export const SAIDA_SEGURA_CALMA_S = 1800;
/** Conta que está saindo de uso e cuja cópia não se conferiu com a do cofre: de quanto em quanto tentar (0.33.2). */
export const CONFERIR_DE_NOVO_S = 60;
/** Conta que está saindo de uso há mais que isto sem andar: uma linha no registro diz o que a segura (0.33.1). */
export const SAIDA_AVISO_S = 600;
/**
 * A posse curta que não termina (tempo com o computador acordado). A posse que ela pegou dura `POSSE_CURTA_S` na nuvem: com
 * três vezes isso, ela já venceu lá, e o que ainda estiver rodando não tem mais direito ao login (0.33.1).
 */
export const POSSE_PRESA_S = 3 * POSSE_CURTA_S;

/**
 * O login guardado aqui não se comparou com o do cofre: o chaveiro não respondeu, ou não gravou. Ninguém sabe qual dos dois é
 * o mais novo, então nada foi gravado por cima e nada pode subir (0.33.2).
 */
export class CopiaNaoConferida extends Error {}

interface OpcoesCom {
  sincronizar?: boolean;
  devolverSempre?: boolean;
  /** Em que pé está o trabalho de quem chama, para o registro dizer onde ele parou. */
  etapa?: () => string;
}

/** Uma posse curta rodando agora. */
interface Curta {
  motivo: MotivoPosse;
  desde: number;
  /** Onde ela está, para o registro dizer o que não terminou. */
  etapa: () => string;
  /** Pegou a posse (e não só aproveitou a que já estava na mão): é ela quem devolve e solta. */
  pegou: boolean;
  /** Passou do prazo, e a saída cuida da conta: o que terminar depois não pega, não devolve e não solta mais nada. */
  largada: boolean;
}

export function nivelDoTier(tier: string | null | undefined): string | null {
  const m = /(\d+x)\b/i.exec(tier ?? "");
  return m ? m[1]!.toLowerCase() : null;
}

/** Abre um login do cofre: primeiro com `conta_id|versao`, depois (cofre ainda na gravação de registro) com o e-mail. */
export function abrirCofre(chave: Buffer, contaId: string, email: string | null, cofre: CofreNuvem): Blob | null {
  return abrirCofreComOrigem(chave, contaId, email, cofre)?.login ?? null;
}

/**
 * Como `abrirCofre`, dizendo se abriu pela gravação de registro. Essa gravação não leva a versão no dado associado:
 * quem grava no banco poderia repor uma antiga com versão nova, então ela nunca substitui uma cópia local mais nova.
 */
export function abrirCofreComOrigem(
  chave: Buffer,
  contaId: string,
  email: string | null,
  cofre: CofreNuvem,
): { login: Blob; registro: boolean; provedor: Provedor } | null {
  try {
    const { login, provedor } = decifrarLoginDe(chave, aadConta(contaId, cofre.versao), cofre.cifrado, cofre.nonce);
    return { login, registro: false, provedor };
  } catch {
    if (!email) return null;
    try {
      const { login, provedor } = decifrarLoginDe(chave, aadRegistro(email), cofre.cifrado, cofre.nonce);
      return { login, registro: true, provedor };
    } catch {
      return null;
    }
  }
}

export class PosseCofre {
  /**
   * Quando não cifrar nada para o cofre (o motivo), mesmo com a chave: o agente diz que a chave deste computador não é a
   * da instalação. Cifrar assim mandaria o login para quem plantou a chave (auditoria de segurança run-3).
   */
  semEscrita: () => string | null = () => null;
  private semEscritaAvisado = false;

  private recusarEscrita(): boolean {
    const motivo = this.semEscrita();
    if (!motivo) {
      this.semEscritaAvisado = false;
      return false;
    }
    if (!this.semEscritaAvisado) this.log.erro(`não mando login para o cofre: ${motivo}`);
    this.semEscritaAvisado = true;
    return true;
  }

  /** Contas (id local) cuja posse este computador pegou, com o motivo. Se ela ainda vale, quem diz é `temPosse`. */
  posses = new Map<string, MotivoPosse>();
  /**
   * Até quando a nuvem disse que cada posse vale (epoch em segundos, contado de quando este computador a pediu). Ela vence
   * lá sozinha: depois de dormir, ou de a conta mudar por fora, a posse lembrada pode já ser de outro computador, e girar o
   * login com ela derrubaria os dois (0.33.0). Sem hora, não vale.
   */
  private valeAte = new Map<string, number>();
  /** Contas que saíram de uso e voltam ao cofre a partir de um horário (depois da conferência da troca). */
  soltarDepois = new Map<string, number>();
  /** Versão do cofre na nuvem, como a última posse mostrou. */
  versaoServidor = new Map<string, number>();
  /** Quando vence o login que está no cofre, como a última posse ou devolução mostrou (epoch em segundos). */
  private venceNoCofre = new Map<string, number>();
  /** Até quando vale o login que está no cofre (a data dele, em ms): é ela que diz qual de dois logins foi feito por último (0.34.4). */
  private fimNoCofre = new Map<string, number>();
  /**
   * Contas cujo login daqui é mais novo que o do cofre: renovado pelas sessões ou pelo agente, ou achado assim. O de
   * antes já não renova, então quem pegasse a conta pelo cofre receberia um login morto. Sai quando a cópia sobe, ou
   * quando a do cofre, emitida depois, entra no lugar.
   */
  renovadas = new Set<string>();
  ultimaSubidaAtiva = 0;
  /** Contas cuja devolução ao cofre já foi recusada e avisada no log (sai quando uma devolução dá certo). */
  private recusaAvisada = new Set<string>();
  /** Contas que saíram de uso e o cofre ainda não aceitou porque outro computador está com elas (avisadas no log). */
  private saidaPresaAvisada = new Set<string>();
  /** Contas cuja cópia daqui saiu de uso sem login renovável (avisadas no log uma vez; sai quando uma devolução dá certo). */
  private semLoginAvisada = new Set<string>();
  /** O login à espera que perdeu e já tem cópia à parte (o hash): a gravação que falha e se repete não faz outra. */
  private copiadaAParte = new Map<string, string>();
  /** O motivo da última recusa do registro de cada conta: ele vai ao log uma vez, e não a cada tentativa (sai quando é aceito). */
  private registroRecusado = new Map<string, string>();
  /** Contas cuja saída deu erro (avisadas no log uma vez; sai quando a conta sai da lista). */
  private erroSaidaAvisado = new Set<string>();
  /** Contas cuja saída não anda (avisadas no log uma vez por saída: a nova apaga a marca). */
  private saidaParadaAvisada = new Set<string>();
  /**
   * Contas que este computador mandou soltar e a nuvem não confirmou (rede caindo na hora). A posse pode ter vencido lá,
   * e outro computador pode ter renovado a conta: ela não conta como na mão, e a próxima posse curta pede uma nova.
   * Antes, a conta ficava na mão só na memória do agente, que daí em diante lia e renovava sem posse, com a cópia velha
   * (suspeita de 27/11/2026, provada na 0.31.0).
   */
  private semConfirmar = new Set<string>();
  /** Contas cuja última devolução ao cofre não deu certo: só soltar não basta, o login daqui ainda precisa subir. */
  private naoSubiu = new Set<string>();
  /** Quando a posse da conta em uso que a nuvem já trocou foi pedida pela última vez (`segurar`). */
  private seguradaEm = new Map<string, number>();
  /** Posses curtas (`com`) rodando agora, por conta. */
  private emCom = new Map<string, Set<Curta>>();
  /** Conta da nuvem cuja pasta nova não se leu depois de renovar, e o código dessa pasta: a tentativa seguinte começa por ela. */
  private montadas = new Map<string, string>();

  constructor(
    private estado: () => EstadoLocal,
    private trocador: Trocador,
    private cred: Credenciais,
    private nuvem: Nuvem,
    private chave: () => Buffer | null,
    private cj: ClaudeJson,
    private relogio: Relogio,
    private log: Log,
    private salvar: () => void,
  ) {}

  conta(id: string): ContaLocal | undefined {
    return this.estado().contas[id];
  }

  /** O provedor da conta (v2): é ele que diz a forma do login dela no cofre e na pasta (Claude ou agy). */
  private prov(c: ContaLocal): Provedor {
    return provedorDe(c);
  }

  /** A conta saiu deste computador (removida pelo painel): nada dela fica para devolver ou soltar. */
  esquecer(id: string): void {
    this.posses.delete(id);
    this.valeAte.delete(id);
    this.tirarDaSaida(id);
    this.semLoginAvisada.delete(id);
    this.versaoServidor.delete(id);
    this.venceNoCofre.delete(id);
    this.fimNoCofre.delete(id);
    this.renovadas.delete(id);
    this.semConfirmar.delete(id);
    this.naoSubiu.delete(id);
    this.seguradaEm.delete(id);
  }

  /**
   * Quando cada conta da lista de saída foi vista pela primeira vez. Fica no estado, e não só na memória, para a lista
   * se refazer depois de um reinício (`retomarSaidas`).
   */
  private get saidas(): Record<string, number> {
    const e = this.estado();
    return (e.saidasPendentes ??= {});
  }

  /**
   * A conta é do outro assistente? As saídas dos dois ficam no mesmo lugar do estado, e cada guardião só mexe nas dele.
   * Antes, o do agy apagava a cada busca as do Claude, que voltavam com a hora de agora: os 30 minutos nunca passavam, e a
   * conta presa segurava a atualização para sempre (24/12/2026).
   */
  private deOutroAssistente(id: string): boolean {
    const c = this.conta(id);
    return !!c && this.prov(c) !== this.trocador.provedor;
  }

  private marcarSaida(id: string, t: number): boolean {
    const s = this.saidas;
    if (s[id] !== undefined) return false;
    s[id] = t;
    return true;
  }

  /**
   * A conta saiu de uso agora (troca, trilha, posse curta que não devolveu): entra na lista a partir de `quando`, com o
   * horário de entrada de agora (uma saída nova segura a calma, mesmo de uma conta que já estava na lista) gravado no
   * estado na hora, para sobreviver a uma queda antes da busca seguinte.
   */
  marcarParaSair(id: string, quando = this.relogio.agora(), { novaSaida = true }: { novaSaida?: boolean } = {}): void {
    this.soltarDepois.set(id, quando);
    // a posse curta que não devolveu (de 5 em 5 min, na leitura das paradas) não é uma saída nova: mantém o horário de
    // entrada, senão a conta seguraria a calma para sempre
    if (novaSaida || this.saidas[id] === undefined) {
      this.saidas[id] = this.relogio.agora();
      this.saidaParadaAvisada.delete(id);
    }
    this.salvar();
  }

  private tirarDaSaida(id: string): void {
    this.soltarDepois.delete(id);
    this.saidaPresaAvisada.delete(id);
    this.erroSaidaAvisado.delete(id);
    const s = this.saidas;
    if (s[id] !== undefined) {
      delete s[id];
      this.salvar();
    }
  }

  /**
   * Quantas contas da lista de saída deste assistente seguram o momento calmo agora: as recém-marcadas (uma troca de agora)
   * seguram; a presa há mais de `SAIDA_SEGURA_CALMA_S` já não. A primeira vez que uma conta é vista aqui conta como a
   * entrada dela, mesmo que o ciclo de saída ainda não tenha passado por ela. Conta também as do estado que a partida ainda não pôs de
   * volta na lista (`retomarSaidas` roda na primeira conversa com a nuvem, depois do portão).
   */
  saidasSegurandoCalma(t = this.relogio.agora()): number {
    let mudou = false;
    for (const id of this.soltarDepois.keys()) mudou = this.marcarSaida(id, t) || mudou;
    if (mudou) this.salvar();
    let n = 0;
    for (const [id, desde] of Object.entries(this.saidas)) {
      // a removida que ficou só no estado sai na partida (`retomarSaidas`)
      if (this.deOutroAssistente(id) || (!this.conta(id) && !this.soltarDepois.has(id))) continue;
      // horário à frente do relógio (a hora do computador foi acertada para trás): conta a partir de agora
      if (desde > t) {
        this.saidas[id] = t;
        this.salvar();
      }
      if (t - Math.min(desde, t) < SAIDA_SEGURA_CALMA_S) n++;
    }
    return n;
  }

  /**
   * Na partida: as contas que estavam saindo quando o agente parou voltam à lista, com o horário de entrada de antes, e
   * o ciclo de saída pede a posse de verdade para devolver. Devolve quem voltou (a faxina da partida não mexe nelas).
   */
  retomarSaidas(): Set<string> {
    const s = this.saidas;
    const voltaram = new Set<string>();
    let mudou = false;
    for (const id of Object.keys(s)) {
      if (!this.conta(id)) {
        delete s[id];
        mudou = true;
        continue;
      }
      if (this.deOutroAssistente(id)) continue;
      if (!this.soltarDepois.has(id)) this.soltarDepois.set(id, this.relogio.agora());
      voltaram.add(id);
    }
    if (mudou) this.salvar();
    return voltaram;
  }

  /**
   * A cópia do login que esta conta tem aqui; undefined quando a leitura falhou (chaveiro sem resposta). Um arquivo cortado não
   * é silêncio: não há login nele, e esperar por ele segurava a conta aqui sem fim (0.33.3).
   */
  private lerCopia(id: string): Promise<Blob | null | undefined> {
    return lerPasta(this.cred, this.trocador.entradaDe(id)).catch(() => undefined);
  }

  porContaId(contaId: string): string | null {
    return Object.values(this.estado().contas).find((c) => c.contaId === contaId)?.id ?? null;
  }

  /** Este computador pegou a posse, e a nuvem não disse outra coisa: ela pode já ter vencido lá. */
  pegou(id: string): boolean {
    return this.posses.has(id) && !this.semConfirmar.has(id);
  }

  /** A posse está com este computador, e ainda vale na nuvem. */
  temPosse(id: string): boolean {
    return this.valiaEm(id, this.relogio.agora());
  }

  /** A posse que este computador pegou ainda valia nesta hora? */
  valiaEm(id: string, t: number): boolean {
    return this.pegou(id) && (this.valeAte.get(id) ?? 0) > t;
  }

  /** Com a posse de uso, a que a nuvem renova a cada busca. */
  temPosseDeUso(id: string): boolean {
    return this.motivoNaMao(id) === "uso";
  }

  /** O motivo da posse que vale agora; undefined sem ela, ou com a que a nuvem não confirmou. */
  motivoNaMao(id: string): MotivoPosse | undefined {
    return this.temPosse(id) ? this.posses.get(id) : undefined;
  }

  /**
   * A nuvem deu a posse desta conta a este computador (quem chama falou com ela). `pedidaEm`: a hora de antes do pedido,
   * porque a resposta pode demorar, e o prazo corre lá.
   */
  naMao(id: string, motivo: MotivoPosse, pedidaEm: number, segundos = POSSE_S): void {
    this.posses.set(id, motivo);
    this.valeAte.set(id, pedidaEm + segundos);
    this.semConfirmar.delete(id);
  }

  /**
   * A nuvem acabou de renovar a posse de uso desta conta (a busca, para a atribuída; a das trilhas, para as delas). A que
   * já tinha vencido aqui não volta por isto: quem precisa dela pede de novo e confere o cofre.
   */
  usoRenovado(contaId: string | null | undefined, pedidaEm: number): void {
    const id = contaId ? this.porContaId(contaId) : null;
    if (id && this.temPosseDeUso(id)) this.valeAte.set(id, pedidaEm + POSSE_S);
  }

  /** A conta está na mão deste computador pelo login comum (posse, saída pendente ou posse curta rodando). */
  ocupada(id: string): boolean {
    return this.posses.has(id) || this.saidas[id] !== undefined || this.emCom.has(id);
  }

  /** Lê o login do cofre; null quando não dá (sem chave, cifrado de outra conta, chave errada). */
  abrir(c: ContaLocal, cofre: CofreNuvem): Blob | null {
    const k = this.chave();
    if (!k) {
      this.log.erro("sem a chave do cofre neste computador: rode `reveza ligar`");
      return null;
    }
    const login = abrirCofre(k, c.contaId!, c.email, cofre);
    if (!login) this.trocador.evento("erro", `O login de ${c.email} no cofre não abriu (chave do cofre diferente?).`, { conta: c.id });
    return login;
  }

  /**
   * A cópia do cofre entra no lugar da local quando é mais nova. Nunca para a conta em uso (a principal é a fonte),
   * a não ser com `principalSemConta`: o assistente saiu da conta, e a principal deixou de ser a fonte de nada.
   *
   * "Mais nova" é a do login feito por último e, no mesmo login, a que vence depois (`maisNovo`), não a de versão maior (0.16.4). O
   * token de renovação gira: o login emitido por último (login feito agora ou renovação) é o único que ainda renova, e o de versão maior
   * pode ser só uma cópia velha que outro computador devolveu ao sair dela. Caso de 16/11/2026: uma conta entrou de novo num computador, o
   * login novo não chegou ao cofre, e o outro computador seguia devolvendo a cópia morta com versão maior; a próxima
   * sincronização trocaria o login vivo pelo morto. Devolve true quando a cópia local é a mais nova e precisa subir.
   *
   * Erro (`CopiaNaoConferida`): não deu para comparar. Quem chama acabou de pegar a posse e não pode ficar com ela: ver
   * `soltarSemSubir`.
   */
  async sincronizar(id: string, cofre: CofreNuvem | null, principalSemConta = false): Promise<boolean> {
    try {
      return await this.sincronizarDentro(id, cofre, principalSemConta);
    } catch (e) {
      throw new CopiaNaoConferida(`o login guardado neste computador não se conferiu com o do cofre (${(e as Error).message})`);
    }
  }

  private async sincronizarDentro(id: string, cofre: CofreNuvem | null, principalSemConta: boolean): Promise<boolean> {
    const c = this.conta(id);
    if (!c || !cofre) return false;
    // login próprio: a cópia do cofre comum é o login de outro computador e nunca entra aqui
    if (c.proprio) return false;
    const prov = this.prov(c);
    this.anotarCofre(id, cofre);
    if (id === this.trocador.ativaAtual && !principalSemConta) return false;
    // na trilha de uma empresa (0.18.0) o login vivo é o da trilha, como o da principal
    if (this.trocador.trilhaDe(id)) return false;
    const local = await lerPasta(this.cred, c.pasta);
    const recusado = this.esperouERecusado(c);
    if (c.versaoCofre !== null && cofre.versao <= c.versaoCofre && local && !recusado) {
      // a mesma versão com login mais novo aqui: uma renovação daqui que não chegou à nuvem
      if (!this.venceDepoisDoCofre(id, local)) return false;
      this.renovadas.add(id);
      return true;
    }
    const k = this.chave();
    const aberto = k && c.contaId ? abrirCofreComOrigem(k, c.contaId, c.email, cofre) : null;
    if (!aberto) {
      this.abrir(c, cofre); // registra o erro de chave
      return false;
    }
    if (aberto.provedor !== prov) {
      // o carimbo dentro do cifrado diz outro assistente: este login não é desta conta (não vai para a pasta dela)
      this.trocador.evento("erro", `O login de ${c.email} no cofre é de outro provedor (${aberto.provedor}); não uso.`, { conta: c.id });
      return false;
    }
    const login = aberto.login;
    const diferenca = this.contraOCofre(c, local, login);
    if (aberto.registro && local && diferenca >= 0) return false;
    if (local && oauthDe(local, prov).refreshToken && diferenca > 0) {
      // A cópia local foi emitida depois da do cofre (login feito aqui, renovação daqui, ou importada): fica a local,
      // e ela sobe na devolução seguinte.
      this.renovadas.add(id);
      return true;
    }
    // o do cofre é o que vale: mesmo que ele não se grave aqui, não há nada daqui a subir
    this.renovadas.delete(id);
    this.naoSubiu.delete(id);
    const h = hashTokenDe(local, prov);
    const outro = h !== hashTokenDe(login, prov);
    const perdeu = !!c.loginEspera && (outro || recusado);
    if (perdeu && outro && oauthDe(local, prov).refreshToken && this.copiadaAParte.get(id) !== h) {
      // o que esperava para subir perdeu: foi recusado, ou a pessoa entrou de novo no outro computador, depois. Ele fica numa cópia à parte
      if (!this.trocador.guardarCopiaDaPrincipal(local!)) throw new Error("a cópia do login daqui não se gravou");
      this.copiadaAParte.set(id, h!);
    }
    await this.cred.gravar(c.pasta, comLoginDe(local, login, prov));
    // só agora: com a gravação recusada, a marca é o que segura o recusado aqui (`devolver`)
    if (perdeu) c.loginEspera = null;
    c.versaoCofre = cofre.versao;
    c.precisaLogin = false;
    c.tokenExpiraEm = expiraEmDe(login, prov) || null;
    return false;
  }

  /** O login feito aqui foi recusado à espera de subir: o do cofre é o que a conta usava até aqui, e volta para o lugar dele. */
  private esperouERecusado(c: ContaLocal): boolean {
    return !!c.loginEspera && c.precisaLogin;
  }

  /**
   * A cópia daqui contra a do cofre (`maisNovo`). A daqui recusada (`precisaLogin`) não ganha pela data, porque um login morto entraria
   * no lugar de um que ainda renova: a favor dela só vale o acesso. Contra ela a data vale: o do cofre foi feito depois. A que foi recusada
   * à espera perde sempre.
   */
  private contraOCofre(c: ContaLocal, local: Blob | null, cofre: Blob): number {
    const prov = this.prov(c);
    if (this.esperouERecusado(c)) return -1;
    const diferenca = maisNovo(local, cofre, prov);
    return c.precisaLogin && diferenca > 0 ? expiraEmDe(local, prov) - expiraEmDe(cofre, prov) : diferenca;
  }

  async pegar(id: string, motivo: MotivoPosse, segundos = POSSE_S): Promise<{ ok: boolean; erro: string | null; cofre: CofreNuvem | null }> {
    const c = this.conta(id);
    if (!c?.contaId) return { ok: false, erro: "conta fora da nuvem", cofre: null };
    // login próprio: a posse é do login comum, que este computador não usa nesta conta
    if (c.proprio) return { ok: false, erro: "este computador usa o login próprio desta conta", cofre: null };
    const pedidaEm = this.relogio.agora();
    const r = await this.nuvem.pegarPosse(c.contaId, motivo, segundos);
    if (r.ok) {
      this.naMao(id, motivo, pedidaEm, segundos);
      if (r.cofre) this.anotarCofre(id, r.cofre);
    }
    return r;
  }

  /** O que a nuvem disse da cópia dela: a versão, quando o acesso vence e, com o login aberto aqui, até quando ele vale. */
  anotarCofre(id: string, cofre: CofreNuvem): void {
    this.versaoServidor.set(id, cofre.versao);
    const vence = cofre.expira_em ? Date.parse(cofre.expira_em) / 1000 : NaN;
    if (Number.isFinite(vence)) this.venceNoCofre.set(id, vence);
    else this.venceNoCofre.delete(id);
    const c = this.conta(id);
    const k = this.chave();
    this.anotarFim(id, k && c?.contaId ? abrirCofre(k, c.contaId, c.email, cofre) : null);
  }

  private anotarFim(id: string, noCofre: Blob | null): void {
    const fim = fimDoLogin(noCofre);
    if (fim) this.fimNoCofre.set(id, fim);
    else this.fimNoCofre.delete(id);
  }

  /** Este login foi emitido depois do que está no cofre? Sem saber quando o do cofre vence, não. */
  private venceDepoisDoCofre(id: string, blob: Blob | null): boolean {
    const vence = this.venceNoCofre.get(id);
    const c = this.conta(id);
    if (!c || vence === undefined) return false;
    const prov = this.prov(c);
    if (!oauthDe(blob, prov).refreshToken) return false;
    const depois = feitoDepois(fimDoLogin(blob), this.fimNoCofre.get(id));
    if (depois < 0 || (depois && !c.precisaLogin)) return depois > 0;
    return expiraEmDe(blob, prov) > vence + FOLGA_VENCE_S;
  }

  /**
   * Com a posse recém-pega da conta em uso (o agente religou, ou ela tinha vencido): se o login daqui é mais novo que o
   * do cofre, ele sobe na mesma volta.
   */
  async conferirCopiaDaAtiva(id: string): Promise<void> {
    if (this.conta(id)?.proprio || this.renovadas.has(id)) return;
    if (this.venceDepoisDoCofre(id, await this.cred.ler(this.trocador.entradaDe(id)).catch(() => null))) this.renovadas.add(id);
  }

  /**
   * O login vivo da conta, para mandar à nuvem: o da principal, o da trilha em que ela está, ou o da pasta dela. Null
   * quando o em uso não é dela (alguém entrou em outra conta à mão e a conferência ainda não viu).
   */
  private async lerVivo(id: string): Promise<Blob | null> {
    const emUso = id === this.trocador.ativaAtual;
    const naTrilha = !emUso && !!this.trocador.trilhaDe(id);
    const blob = await this.cred.ler(this.trocador.entradaDe(id));
    if (emUso && !(await this.trocador.principalEhDe(id, blob))) return null;
    if (naTrilha && (await this.trocador.loginDeOutraConta(id, blob))) return null;
    return blob;
  }

  /**
   * O login desta conta que vale aqui, o mesmo que sobe ao cofre (0.34.0, para a data em que ele acaba). Lança quando não se sabe: não se
   * leu, ou o que está em uso não é dela ou não é inteiro. A data de outra cópia, no lugar, seria a de um login que já saiu.
   */
  async loginQueVale(id: string): Promise<Blob | null> {
    const c = this.conta(id);
    if (!c) return null;
    const entrada = this.trocador.entradaDe(id);
    const blob = await lerPasta(this.cred, entrada);
    if (entrada === c.pasta) return oauth(blob).refreshToken ? blob : null;
    const dela = id === this.trocador.ativaAtual ? await this.trocador.principalEhDe(id, blob) : !(await this.trocador.loginDeOutraConta(id, blob));
    if (!dela || !oauth(blob).refreshToken) throw new Error("o login em uso não é o desta conta");
    if (fimDoLogin(blob)) return blob;
    // o assistente regravou o login em uso sem a data: a da pasta vale, se o login é o mesmo
    const daPasta = await lerPasta(this.cred, c.pasta);
    return hashRenovacaoDe(daPasta, "claude") === hashRenovacaoDe(blob, "claude") ? daPasta : blob;
  }

  /**
   * O cofre guarda um login emitido depois deste? Acontece quando a posse venceu e outro computador renovou a conta, ou entrou de
   * novo nela: o daqui já não renova, ou acaba antes, e mandá-lo por cima deixaria a conta com ele.
   */
  private cofreMaisNovo(id: string, blob: Blob | null): boolean {
    const depois = feitoDepois(this.fimNoCofre.get(id), fimDoLogin(blob));
    if (depois > 0 || (depois && !this.conta(id)?.precisaLogin)) return depois > 0;
    const vence = expiraEmDe(blob, this.trocador.provedor);
    return !!vence && (this.venceNoCofre.get(id) ?? 0) > vence + FOLGA_VENCE_S;
  }

  /**
   * A renovação trocou o login que veio do cofre, e a conta não vai ficar aqui: a cópia nova, a única que ainda renova,
   * volta ao cofre antes de a daqui ser apagada. Com a posse na mão de quem chama. Se a nuvem não aceitar, fica uma
   * cópia neste computador.
   */
  private async guardarRenovado(contaId: string, cofre: CofreNuvem, login: Blob): Promise<void> {
    const k = this.chave();
    const prov = this.trocador.provedor;
    if (k && !this.recusarEscrita()) {
      const { cifrado, nonce } = cifrarLoginDe(k, aadConta(contaId, cofre.versao + 1), login, prov);
      const r = await this.nuvem.devolverCofre(contaId, cifrado, nonce, cofre.versao, epochParaIso(expiraEmDe(login, prov))).catch(() => null);
      if (r?.ok) return;
      this.log.erro(`o login renovado de uma conta que chegou do cofre não voltou a ele: ${r?.erro ?? "sem resposta"}`);
    }
    this.trocador.guardarCopiaDaPrincipal(login);
  }

  /** Cifra o login mais novo da conta e devolve ao cofre (exige a posse). */
  /** `deAntes`: a faxina da partida. A posse pode ter ficado na nuvem, e "sem posse" é o esperado, não um erro. */
  async devolver(id: string, opcoes: { deAntes?: boolean } = {}): Promise<boolean> {
    // a marca sai antes de ler o login: a renovação que chegar durante a subida marca de novo, e não se perde
    const marcada = this.renovadas.delete(id);
    let r: boolean | "cofre" = false;
    try {
      r = await this.devolverDentro(id, opcoes);
      return r === true;
    } finally {
      if (marcada && r === false) this.renovadas.add(id);
      if (r === false) this.naoSubiu.add(id);
      else this.naoSubiu.delete(id);
    }
  }

  /** Devolve "cofre" quando o login de lá é o mais novo: nada sobe, e não há o que tentar de novo. */
  private async devolverDentro(id: string, { deAntes = false }: { deAntes?: boolean }): Promise<boolean | "cofre"> {
    const c = this.conta(id);
    if (c?.proprio) return this.devolverProprio(id);
    const k = this.chave();
    if (!c?.contaId || (!deAntes && !this.posses.has(id))) return false;
    if (!k || this.recusarEscrita()) {
      // na faxina, falha daqui não é "nada a devolver": a conta seria solta com o login de antes no cofre (0.33.0)
      if (deAntes) throw new Error("não dá para gravar no cofre agora");
      return false;
    }
    const prov = this.prov(c);
    // a faxina só cuida de conta parada, cujo login é o da pasta dela
    const blob = deAntes ? await this.lerCopia(id) : await this.lerVivo(id);
    if (blob === undefined) throw new Error("o login não se leu agora");
    if (!oauthDe(blob, prov).refreshToken) return false;
    if (this.cofreMaisNovo(id, blob)) return "cofre";
    // o login que espera só sobe provado vivo: recusado, ou vencido e sem renovar, ele tomaria o lugar do que a conta usa
    if (c.loginEspera && (this.esperouERecusado(c) || expiraEmDe(blob, prov) <= this.relogio.agora())) return "cofre";
    const anterior = this.versaoServidor.get(id) ?? c.versaoCofre ?? 0;
    const nova = anterior + 1;
    const { cifrado, nonce } = cifrarLoginDe(k, aadConta(c.contaId, nova), blob!, prov);
    const exp = expiraEmDe(blob, prov);
    const r = await this.nuvem.devolverCofre(c.contaId, cifrado, nonce, anterior, exp ? epochParaIso(exp) : null);
    if (!r.ok) {
      const semPosse = /sem posse/.test(r.erro ?? "");
      // Uma vez por episódio: antes, a mesma recusa saía a cada ciclo de 15 s, o dia todo (16/11/2026: 2.274 vezes).
      if (!(deAntes && semPosse) && !this.recusaAvisada.has(id)) {
        this.log.erro(`o cofre recusou a versão nova de ${c.email}: ${r.erro ?? "sem motivo"}`);
        this.recusaAvisada.add(id);
      }
      // A posse que este computador achava ter já venceu na nuvem: sai da lista, para a próxima tentativa pedir uma
      // nova em vez de repetir a devolução sem posse para sempre (o login novo da conta nunca chegava ao cofre).
      if (semPosse) this.posses.delete(id);
      // "versão do cofre mudou": alguém gravou no meio. A posse pedida de novo traz a versão e o vencimento do que está
      // lá, e a próxima tentativa sabe qual dos dois logins é o mais novo antes de gravar por cima.
      if (r.versao !== null) {
        if (r.versao !== anterior) this.posses.delete(id);
        this.versaoServidor.set(id, r.versao);
      }
      return false;
    }
    this.recusaAvisada.delete(id);
    this.semLoginAvisada.delete(id);
    if (r.versao !== nova) this.log.erro(`o cofre gravou ${c.email} na versão ${r.versao}, e não ${nova}: o cifrado não vai abrir`);
    c.versaoCofre = r.versao ?? nova;
    this.versaoServidor.set(id, c.versaoCofre);
    if (exp) this.venceNoCofre.set(id, exp);
    this.anotarFim(id, blob);
    this.salvar();
    return true;
  }

  /**
   * Login próprio (0.28.0): cifra o login vivo desta conta e grava no cofre próprio (conta, computador), sem posse.
   * Nunca no cofre comum. Recusa de versão: guarda a da nuvem e a próxima tentativa parte dela.
   */
  async devolverProprio(id: string, refeita = false): Promise<boolean> {
    const c = this.conta(id);
    const k = this.chave();
    const pc = this.estado().nuvem.computadorId;
    if (!c?.proprio || !c.contaId || !k || !pc || !this.nuvem.gravarLoginProprio || this.recusarEscrita()) return false;
    // o login próprio caído nunca sobe: a gravação o daria por válido na nuvem; só o Entrar neste computador o põe de pé
    if (c.precisaLogin) return false;
    const prov = this.prov(c);
    const blob = await this.lerVivo(id);
    if (!oauthDe(blob, prov).refreshToken) return false;
    const anterior = c.versaoProprio ?? 0;
    const nova = anterior + 1;
    const { cifrado, nonce } = cifrarLoginDe(k, aadProprio(c.contaId, pc, nova), blob!, prov);
    const exp = expiraEmDe(blob, prov);
    const r = await this.nuvem.gravarLoginProprio(c.contaId, cifrado, nonce, anterior, exp ? epochParaIso(exp) : null, c.orgUuid ?? null);
    // Só este computador grava o login próprio dele: versão diferente na nuvem é o estado daqui que se perdeu (cópia
    // restaurada, agente reinstalado). A cópia local é a fonte; refaz uma vez a partir da versão da nuvem.
    if (!r.ok && !refeita && r.versao !== null && r.versao !== anterior) {
      c.versaoProprio = r.versao;
      return this.devolverProprio(id, true);
    }
    if (!r.ok) {
      if (!this.recusaAvisada.has(id)) {
        this.log.erro(`a nuvem recusou o login próprio de ${c.email}: ${r.erro ?? "sem motivo"}`);
        this.recusaAvisada.add(id);
      }
      if (r.versao !== null) {
        c.versaoProprio = r.versao;
        this.salvar();
      }
      return false;
    }
    this.recusaAvisada.delete(id);
    c.versaoProprio = r.versao ?? nova;
    this.salvar();
    return true;
  }

  /** Solta a posse. Sem a confirmação da nuvem, a conta entra na lista de saída, que manda soltar de novo a cada busca. */
  async soltar(id: string): Promise<void> {
    const c = this.conta(id);
    if (!c?.contaId) return;
    try {
      await this.nuvem.soltarPosse(c.contaId);
    } catch (e) {
      if (this.posses.has(id)) {
        this.semConfirmar.add(id);
        if (!this.soltarDepois.has(id)) this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false });
      }
      throw e;
    }
    this.posses.delete(id);
    this.semConfirmar.delete(id);
    this.naoSubiu.delete(id);
  }

  /**
   * A faxina da partida: a posse que pode ter ficado de antes (o agente caiu com uma conta parada na mão) volta ao cofre
   * com a cópia daqui e é solta. "Sem posse" é o esperado, e não é erro. False quando a nuvem não respondeu: nada foi
   * solto, porque o cofre ficaria com o login de antes, que já não renova (0.33.0); quem chama tenta de novo.
   */
  async limparDeAntes(id: string): Promise<boolean> {
    const c = this.conta(id);
    // pega de novo desde a partida, ou com uma posse curta rodando agora: a posse e o login são de quem a pegou
    if (!c?.contaId || this.ocupada(id)) return true;
    const versao = this.versaoServidor.get(id) ?? c.versaoCofre ?? 0;
    try {
      await this.devolver(id, { deAntes: true });
    } catch {
      return false;
    }
    if (this.ocupada(id)) return true;
    if (this.naoSubiu.has(id) && (this.versaoServidor.get(id) ?? versao) !== versao) {
      // a posse era daqui, e a versão do cofre é outra (o agente caiu entre gravar lá e anotar aqui): a saída pede a posse
      // de novo e confere qual dos dois logins é o mais novo antes de soltar
      this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false });
      return true;
    }
    this.naoSubiu.delete(id);
    // sem resposta, ela vence sozinha na nuvem em 2 min, com o login já no cofre
    await this.nuvem.soltarPosse(c.contaId).catch(() => undefined);
    return true;
  }

  /**
   * A conta sai da mão sem perder o login (a troca para ela não firmou, ou o serviço vai desligar): com o login no cofre,
   * solta; o que não subiu (rede fora, cópia que não se leu) fica na lista de saída, que devolve e solta nas próximas
   * buscas. Soltar sem ele ter subido deixaria no cofre o login de antes, que já não renova (0.31.0).
   */
  async largar(id: string): Promise<void> {
    await this.devolver(id).catch(() => false);
    if (this.naoSubiu.has(id)) {
      this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false });
      // ninguém mais a renova na nuvem, e ela vence lá: quem precisar da conta antes de o login subir pede outra
      if (this.posses.has(id)) this.semConfirmar.add(id);
    } else await this.soltar(id).catch(() => undefined);
  }

  /**
   * A posse recém-pega sai da mão porque a cópia daqui não se conferiu com a do cofre (`CopiaNaoConferida`): nada sobe, e a
   * próxima tentativa pede outra posse e confere de novo. Com ela na memória, a devolução seguinte mandaria ao cofre uma
   * cópia que pode ser a velha, e a conta ficaria presa a este computador (0.33.2). `minha`: a posse curta de quem chama.
   * `daSaida`: quem chama é a própria saída.
   */
  async soltarSemSubir(id: string, { minha, daSaida = false }: { minha?: Curta; daSaida?: boolean } = {}): Promise<void> {
    const c = this.conta(id);
    const outra = [...(this.emCom.get(id) ?? [])].some((x) => x !== minha);
    // de fora de uma posse curta, com uma rodando: a que está na memória é a dela, e a cópia dela já se conferiu
    if (minha || !outra) {
      this.posses.delete(id);
      this.semConfirmar.delete(id);
    }
    // em uso aqui: as sessões seguem com o login dela, então na nuvem ela fica, e a busca seguinte pede a posse de novo
    if (!c?.contaId || id === this.trocador.ativaAtual || this.trocador.trilhaDe(id)) return;
    // Alguém daqui usa ou renova o login dela agora, ou o que já se renovou aqui ainda não subiu: solta, a conta iria a outro
    // computador com o login que não renova mais. A saída espera, pede a posse de novo, confere, devolve e só então solta.
    const segura = outra || this.trocador.travaConta(id).ocupada || this.renovadas.has(id) || this.naoSubiu.has(id);
    if (segura || (!daSaida && this.soltarDepois.has(id))) return this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false });
    try {
      await this.nuvem.soltarPosse(c.contaId);
      // a que alguém pegou durante a espera pode ter chegado à nuvem antes desta soltura: não se sabe, e quem precisar pede outra
      this.posses.delete(id);
    } catch {
      this.posses.delete(id);
      this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false });
    }
  }

  /**
   * A conta segue em uso aqui, e a nuvem já mandou outra que ainda não entrou (a troca falhou, ou espera). A nuvem só
   * renova a posse da conta atribuída: a daqui vencia em 2 minutos, e outro computador podia pegá-la e renovar o login que
   * as sessões daqui usam. Pede uma posse de renovação, no máximo uma vez a cada `intervaloS`. False quando a nuvem
   * recusa: a conta já é de outro computador, e este não a segura.
   */
  async segurar(id: string, intervaloS = SEGURAR_S): Promise<boolean> {
    const c = this.conta(id);
    // o login próprio (0.28.0) é só deste computador: ninguém o tira daqui
    if (!c?.contaId || c.proprio) return true;
    const t = this.relogio.agora();
    if (this.temPosse(id) && t - (this.seguradaEm.get(id) ?? -Infinity) < intervaloS) return true;
    const r = await this.nuvem.pegarPosse(c.contaId, "renovacao", POSSE_S).catch(() => null);
    if (!r?.ok) {
      // Outro computador já está com ela: a daqui deixou de valer. A conta só atribuída a outro segue na mão até a posse
      // vencer, para o login renovado aqui ainda subir ao cofre.
      if (r?.erro === "conta com outro computador") this.posses.delete(id);
      return false;
    }
    if (r.cofre) this.anotarCofre(id, r.cofre);
    // na nuvem ela deixou de ser a posse de uso, a que a busca renova: se a nuvem voltar atrás, o agente pede a de uso
    this.naMao(id, "renovacao", t);
    this.seguradaEm.set(id, t);
    return true;
  }

  /** Posse curta: pega, sincroniza, faz o trabalho, devolve ao cofre se o login mudou, solta. null = sem posse. */
  async com<T>(
    id: string,
    motivo: MotivoPosse,
    fn: () => Promise<T>,
    opcoes: OpcoesCom = {},
  ): Promise<T | null> {
    // enquanto uma posse curta roda, a saída da mesma conta não solta a posse dela (processarSaida)
    const curta: Curta = { motivo, desde: this.relogio.agora(), etapa: () => "o pedido da posse", pegou: false, largada: false };
    const abertas = this.emCom.get(id) ?? new Set<Curta>();
    this.emCom.set(id, abertas.add(curta));
    try {
      return await noPrazo(this.relogio, this.comDentro(id, motivo, fn, opcoes, curta), POSSE_PRESA_S, () => this.largarCurta(id, curta));
    } finally {
      abertas.delete(curta);
      if (!abertas.size && this.emCom.get(id) === abertas) this.emCom.delete(id);
    }
  }

  /**
   * A posse curta não terminou no prazo. A conta deixa de contar como em uso por ela, e a saída (que pede a posse de novo e
   * confere qual login é o mais novo) devolve e solta o que ela pegou. Devolve o texto do erro.
   */
  private largarCurta(id: string, curta: Curta): string {
    curta.largada = true;
    if (curta.pegou) this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false });
    const erro = `não terminou em ${POSSE_PRESA_S / 60} min e foi largada; parou em: ${curta.etapa()}`;
    // a linha sai daqui, e não de quem chamou: nem todos escrevem o erro que recebem
    this.log.erro(`a posse curta (${curta.motivo}) de ${this.conta(id)?.email ?? id} ${erro}`);
    return erro;
  }

  private async comDentro<T>(
    id: string,
    motivo: MotivoPosse,
    fn: () => Promise<T>,
    opcoes: OpcoesCom,
    curta: Curta,
  ): Promise<T | null> {
    const trabalho = opcoes.etapa ?? (() => "o trabalho com a conta");
    const cp = this.conta(id);
    if (cp?.proprio) {
      // login próprio: o trabalho roda sem posse (o login é só deste computador); se ele mudou, a cópia vai ao cofre
      // próprio
      const prov = this.prov(cp);
      const antes = hashTokenDe(await this.cred.ler(cp.pasta), prov);
      try {
        curta.etapa = trabalho;
        return await fn();
      } finally {
        curta.etapa = () => "a cópia do login próprio";
        const depois = hashTokenDe(await this.cred.ler(cp.pasta), prov);
        if (opcoes.devolverSempre || antes !== depois) await this.devolver(id).catch(() => false);
      }
    }
    const jaTinha = this.temPosse(id);
    let subir = false;
    if (!jaTinha) {
      const r = await this.pegar(id, motivo, POSSE_CURTA_S);
      if (!r.ok) return null;
      if (curta.largada) {
        // a resposta chegou depois do prazo: ninguém mais espera por ela, e a posse não pode ficar na mão
        this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false });
        return null;
      }
      curta.pegou = true;
      curta.etapa = () => "a cópia do cofre";
      if (opcoes.sincronizar !== false) {
        try {
          subir = await this.sincronizar(id, r.cofre);
        } catch (e) {
          // largada no prazo: quem cuida da conta é a saída, e a posse de agora pode ser de outra leitura
          if (!curta.largada) await this.soltarSemSubir(id, { minha: curta });
          throw e;
        }
      }
    }
    const c = this.conta(id)!;
    const prov = this.prov(c);
    curta.etapa = () => "a leitura do login";
    // undefined: a pasta não respondeu, e ninguém sabe se o login mudou
    const hash = () => lerPasta(this.cred, c.pasta).then((b) => hashTokenDe(b, prov), () => undefined);
    const antes = await hash();
    if (curta.largada) return null;
    try {
      curta.etapa = trabalho;
      return await fn();
    } finally {
      if (!jaTinha) {
        curta.etapa = () => "a devolução ao cofre";
        const depois = await hash();
        const mudou = antes !== depois || depois === undefined;
        let pode = true;
        // a cópia daqui é mais nova que a do cofre: sobe já, mesmo sem mudar agora. Se é o de lá que vale, não há o que tentar de novo: solta
        if (!curta.largada && (opcoes.devolverSempre || subir || mudou)) pode = (await this.devolver(id).catch(() => false)) || !this.naoSubiu.has(id);
        if (curta.largada) {
          // a saída já cuidou da conta, e a posse de agora pode ser de outra leitura; o login que mudou ainda precisa subir
          if (mudou) this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false });
        } else if (pode) await this.soltar(id).catch(() => undefined);
        else this.marcarParaSair(id, this.relogio.agora(), { novaSaida: false }); // tenta devolver de novo na próxima busca
      }
    }
  }

  /**
   * Conta que a nuvem conhece e este computador não: monta a pasta dela a partir do cofre (com a posse já pega).
   *
   * Erro (`CopiaNaoConferida`): não se sabe qual login vale, e nada foi apagado. Quem chama não solta a conta: ela já foi
   * solta aqui se o do cofre ainda é o que renova; senão a posse vence sozinha, e o login vivo fica na pasta nova: a tentativa
   * seguinte começa por ela, e a varredura (`arrumarPastas`) a adota quando ela responder.
   */
  async materializar(contaId: string, email: string | null, cofre: CofreNuvem | null, renovar: (pasta: string) => Promise<void>): Promise<string | null> {
    const k = this.chave();
    if (!k || !cofre) return null;
    const login = abrirCofre(k, contaId, email, cofre);
    if (!login) {
      this.trocador.evento("erro", `O login de ${email ?? "uma conta"} no cofre não abriu (chave do cofre diferente?).`, { contaId });
      return null;
    }
    // a pasta de uma tentativa que não se leu depois de renovar: o login que vale pode estar só nela
    const deAntes = this.montadas.get(contaId);
    const id = deAntes ?? this.trocador.novoId();
    const pasta = this.trocador.novaPasta(id);
    // o do cofre segue sendo o que renova: a pasta nova sai, e a conta fica livre
    const desistir = async (e: unknown): Promise<never> => {
      await this.cred.apagar(pasta).catch(() => undefined);
      await this.nuvem.soltarPosse(contaId).catch(() => undefined); // sem resposta, ela vence sozinha
      throw new CopiaNaoConferida(`o login que veio do cofre não se guardou neste computador (${(e as Error).message})`);
    };
    const prov = this.trocador.provedor;
    let vivo = login;
    const lerNova = async () => {
      const novo = await lerPasta(this.cred, pasta).catch((e: Error) => {
        // pode ter renovado: o login que vale está só nesta pasta, e o do cofre já não serve a ninguém
        this.montadas.set(contaId, id);
        throw new CopiaNaoConferida(`o login que veio do cofre não se leu depois de renovar (${e.message})`);
      });
      this.montadas.delete(contaId);
      if (novo && oauthDe(novo, prov).refreshToken && maisNovo(novo, login, prov) > 0) vivo = novo;
      return novo;
    };
    if (deAntes) await lerNova();
    // a pasta de antes pode ter só o login gasto, com um mais novo no cofre
    if (vivo === login) await this.cred.gravar(pasta, login).catch(desistir);
    // o /usage do agy responde pela conta em uso, e não por esta: quem diz de quem ela é, é a nuvem (0.33.6)
    let perfil = prov === "agy" ? { accountUuid: null, email: email?.toLowerCase() ?? null, orgUuid: null, org: null, orgTipo: null, tier: null } : await this.trocador.identidade(vivo);
    if (!perfil) {
      await renovar(pasta).catch(() => undefined);
      perfil = await this.trocador.identidade(await lerNova());
    }
    const renovado = vivo !== login;
    // sem resposta de quem é, ou de uma conta que aqui usa o login próprio: ela não fica neste computador
    const dona = perfil ? this.trocador.contaDoPerfil(perfil) : null;
    if (renovado && (!perfil || (dona && this.conta(dona)?.proprio))) await this.guardarRenovado(contaId, cofre, vivo);
    if (!perfil) {
      await this.cred.apagar(pasta);
      return null;
    }
    const existente = this.trocador.contaDoPerfil(perfil);
    // o login comum nunca entra na pasta de um login próprio daqui (renovar um derrubaria o outro)
    if (existente && this.conta(existente)?.proprio) {
      this.trocador.evento("erro", `O login do cofre de ${email ?? "uma conta"} abriu como uma conta que este computador usa pelo login próprio; não entrou.`, { contaId });
      await this.cred.apagar(pasta);
      return null;
    }
    const final = existente ?? this.trocador.registrar(perfil, pasta, login, id);
    const c = this.conta(final)!;
    let daqui = false;
    // (a pasta é a mesma quando o agente adotou a nova enquanto esta montagem esperava)
    if (existente && c.pasta !== pasta) {
      try {
        // a conta já estava aqui, ainda fora da nuvem: fica o login mais novo, como em `sincronizar`
        const local = await lerPasta(this.cred, c.pasta);
        daqui = !!oauthDe(local, prov).refreshToken && maisNovo(local, vivo, prov) > 0;
        if (!daqui) await this.cred.gravar(c.pasta, comLoginDe(local, vivo, prov));
      } catch (e) {
        if (renovado) await this.guardarRenovado(contaId, cofre, vivo);
        return desistir(e);
      }
      // a varredura pode ter posto esta pasta no lugar da outra durante a espera
      if (c.pasta !== pasta) await this.cred.apagar(pasta);
    }
    c.contaId = contaId;
    if (!daqui) c.versaoCofre = cofre.versao;
    this.anotarCofre(final, cofre);
    if (renovado || daqui) this.renovadas.add(final);
    if (!existente && this.trocador.provedor !== "agy") {
      await this.cj
        .gravarConta(path.join(pasta, ".claude.json"), {
          accountUuid: perfil.accountUuid,
          emailAddress: perfil.email,
          organizationUuid: perfil.orgUuid,
          organizationName: perfil.org,
        })
        .catch(() => undefined);
    }
    this.trocador.evento("conexao", `${perfil.email} chegou do cofre.`, { conta: final });
    this.salvar();
    return final;
  }

  /** O último registro desta conta foi recusado porque ela está com outro computador? */
  comOutro(id: string): boolean {
    return this.registroRecusado.get(id) === COM_OUTRO;
  }

  /**
   * Conta conectada aqui entra na nuvem (registro com `<email>|registro`) e é regravada com `conta_id|versao`.
   * Desde a v3 a conta do agy também entra: o registro da nuvem (0057) recebe o provedor e a identidade dela é
   * (e-mail, provedor) — organização, plano e uuid são do Claude e vão vazios para ela. A cifra é a de sempre,
   * com o carimbo do provedor dentro do login cifrado.
   */
  async registrarNaNuvem(id: string): Promise<boolean> {
    const c = this.conta(id);
    // login próprio: nunca pelo registro (que grava no cofre comum); a conta já existe na nuvem
    if (c?.proprio) return this.devolver(id);
    const k = this.chave();
    if (!c || !k || this.recusarEscrita()) return false;
    const prov = this.prov(c);
    const ativa = id === this.trocador.ativaAtual;
    const blob = await this.lerVivo(id);
    if (!oauthDe(blob, prov).refreshToken) return false;
    const { cifrado, nonce } = cifrarLoginDe(k, aadRegistro(c.email), blob!, prov);
    const exp = expiraEmDe(blob, prov);
    const r = await this.nuvem.registrarConta(c.email, c.org, c.plano, nivelDoTier(c.tier), cifrado, nonce, exp ? epochParaIso(exp) : null, c.orgUuid, c.accountUuid, prov);
    if (!r.ok || !r.conta_id) {
      // conta em uso em outro computador é rotina na conferência de identidade: não é erro deste computador
      if (r.erro !== COM_OUTRO && this.registroRecusado.get(id) !== (r.erro ?? "")) {
        this.log.erro(`a nuvem não registrou ${c.email}: ${r.erro ?? "sem motivo"}`);
      }
      this.registroRecusado.set(id, r.erro ?? "");
      return false;
    }
    this.registroRecusado.delete(id);
    c.contaId = r.conta_id;
    c.versaoCofre = r.versao;
    if (r.versao !== null) this.versaoServidor.set(id, r.versao);
    this.salvar();
    // Regrava com o dado associado definitivo. A conta em uso fica com a posse de uso (se a nuvem a atribuiu aqui).
    if (ativa) {
      const jaNaMao = this.posses.has(id);
      let p = await this.pegar(id, "uso");
      if (!p.ok) p = await this.pegar(id, "login", 60);
      if (!p.ok) return true;
      const ok = await this.devolver(id).catch(() => false);
      // a que já estava na mão segue: as sessões usam este login enquanto a conta que a nuvem mandou não entra
      if (!jaNaMao && this.posses.get(id) !== "uso") await this.soltar(id).catch(() => undefined);
      return ok;
    }
    const ok = await this.com(id, "login", async () => true, { sincronizar: false, devolverSempre: true });
    return ok === true;
  }

  /** Contas que saíram de uso: devolve ao cofre e solta, quando passou a hora (e se não voltaram a ser a ativa). */
  async processarSaidas(): Promise<void> {
    const t = this.relogio.agora();
    const s = this.saidas;
    let mudou = false;
    for (const id of Object.keys(s)) {
      if (this.soltarDepois.has(id) || this.deOutroAssistente(id)) continue;
      delete s[id];
      mudou = true;
    }
    for (const id of this.soltarDepois.keys()) mudou = this.marcarSaida(id, t) || mudou;
    if (mudou) this.salvar();
    for (const [id, desde] of [...this.soltarDepois]) {
      // a que voltou a ser a ativa (ou foi para uma trilha) sai da lista já, sem esperar a hora da próxima tentativa
      const c = this.conta(id);
      if (id === this.trocador.ativaAtual || this.trocador.trilhaDe(id) || !c?.contaId) {
        this.tirarDaSaida(id);
        continue;
      }
      if (t < desde) continue;
      try {
        await this.processarSaida(id, t);
      } catch (e) {
        // uma conta com erro (o chaveiro recusou gravar, por exemplo) não segura as outras: tenta na próxima busca
        if (!this.erroSaidaAvisado.has(id)) {
          this.log.erro(`a saída de ${this.conta(id)?.email ?? id} falhou: ${(e as Error).message}; sigo tentando`);
          this.erroSaidaAvisado.add(id);
        }
      }
    }
  }

  private async processarSaida(id: string, t: number): Promise<void> {
    const c = this.conta(id)!;
    // uma posse curta da mesma conta rodando agora: a posse e o login são dela; tenta na próxima busca
    if (this.emCom.has(id)) return this.avisarSaidaParada(id, t, this.curtaAberta(id, t));
    // o mesmo com quem lê ou renova sem posse curta: o login pode estar girando agora (0.33.2)
    if (this.trocador.travaConta(id).ocupada) return this.avisarSaidaParada(id, t, "o login dela está em uso aqui (uma leitura, uma renovação ou uma troca)");
    if (this.semConfirmar.has(id) && !this.naoSubiu.has(id) && !this.renovadas.has(id)) {
      // o login já está no cofre: falta só a nuvem confirmar que soltou
      await this.soltar(id);
      this.tirarDaSaida(id);
      return;
    }
    if (c.proprio) {
      // login próprio: não há posse a soltar nem cofre comum; a cópia daqui vai ao cofre próprio (a da pasta segue a
      // fonte, então a recusa não segura a saída)
      await this.devolver(id).catch(() => false);
      this.tirarDaSaida(id);
      return;
    }
    const copia = await this.lerCopia(id);
    // a leitura falhou: tenta na próxima busca, sem mexer no cofre
    if (copia === undefined) return this.avisarSaidaParada(id, t, "o login guardado aqui não se leu (o chaveiro não respondeu)");
    // a posse curta pode ter começado durante a leitura (e trazido o login do cofre): a cópia lida já não vale
    if (this.emCom.has(id) || this.trocador.travaConta(id).ocupada) return;
    if (!oauthDe(copia, this.prov(c)).refreshToken) {
      // A cópia daqui não tem login renovável (a renovação foi recusada e o assistente esvaziou o login): não há o que
      // devolver. Antes, a devolução saía calada a cada busca e a conta ficava na lista para sempre, segurando a
      // atualização deste computador (27/11/2026). O cofre segue com a cópia dele.
      if (!this.semLoginAvisada.has(id)) {
        this.log.info(`${c.email} saiu de uso sem login renovável aqui: nada a devolver ao cofre`);
        this.semLoginAvisada.add(id);
      }
      // a posse segue na mão se a nuvem não respondeu: fica na lista e solta na próxima busca
      if (this.posses.has(id)) await this.soltar(id);
      this.tirarDaSaida(id);
      return;
    }
    if (this.posses.has(id) && this.cofreMaisNovo(id, copia)) {
      // a posse venceu enquanto este computador dormia, e outro renovou a conta: a do cofre fica, e nada sobe daqui
      await this.soltar(id); // sem resposta da nuvem, a posse segue na mão: fica na lista e solta na próxima busca
      this.tirarDaSaida(id);
      return;
    }
    // o login feito aqui que espera para subir (0.34.4): quem pega a posse, prova e sobe é a busca (`registrarEsperando`)
    if (!this.posses.has(id) && c.loginEspera) return this.tirarDaSaida(id);
    if (!this.posses.has(id)) {
      // Saiu de uso sem posse (a nuvem não a tinha atribuído aqui, ou a posse curta venceu): posse curta só para
      // devolver. Com outro computador usando a conta, tenta de novo daqui a pouco, sem desistir: a cópia daqui pode
      // ser a única viva (um login feito agora), e desistir a deixava fora do cofre para sempre (16/11/2026).
      const p = await this.pegar(id, "renovacao", 60).catch(() => null);
      if (!p?.ok) {
        if (!this.saidaPresaAvisada.has(id)) {
          this.log.erro(`${c.email} saiu de uso sem posse e o cofre não aceitou a cópia daqui (${p?.erro ?? "sem resposta"}); tento de novo a cada ${SAIDA_DE_NOVO_S / 60} min`);
          this.saidaPresaAvisada.add(id);
        }
        this.soltarDepois.set(id, t + SAIDA_DE_NOVO_S);
        return;
      }
      // o cofre guarda o que já não renova: se a conferência falhar agora, a conta não é solta (`soltarSemSubir`). A marca de
      // antes vive na memória, e um reinício a apaga (0.33.2)
      if (this.venceDepoisDoCofre(id, copia)) this.renovadas.add(id);
      // Com a posse de novo, vale a mais nova: se a do cofre é a mais nova (outro computador entrou de novo nela
      // ou a renovou), ela fica aqui e não há o que devolver.
      const versao = c.versaoCofre;
      let subir: boolean;
      try {
        subir = await this.sincronizar(id, p.cofre);
      } catch (e) {
        await this.soltarSemSubir(id, { daSaida: true });
        this.soltarDepois.set(id, t + CONFERIR_DE_NOVO_S);
        throw e;
      }
      if (!subir && c.versaoCofre !== versao) {
        await this.soltar(id);
        this.tirarDaSaida(id);
        return;
      }
    }
    const subiu = await this.devolver(id).catch(() => false);
    if (subiu || !this.naoSubiu.has(id)) {
      // ainda com a posse: a nuvem só aceita a marca de login de quem está com a conta. Se é o do cofre que vale, nada subiu, e só solta
      if (subiu) await this.aposDevolver(id).catch(() => undefined);
      this.semLoginAvisada.delete(id);
      await this.soltar(id); // sem resposta da nuvem, fica na lista e solta na próxima busca
      this.tirarDaSaida(id);
    }
    // devolução recusada: fica na lista; sem posse (venceu na nuvem), a próxima volta pede outra
    else this.avisarSaidaParada(id, t, "o cofre não aceitou a cópia daqui");
  }

  /** O que a posse curta aberta há mais tempo nesta conta está fazendo. */
  private curtaAberta(id: string, t: number): string {
    const [c] = this.emCom.get(id) ?? [];
    return c ? `posse curta (${c.motivo}) aberta há ${Math.floor((t - c.desde) / 60)} min, em: ${c.etapa()}` : "posse curta aberta";
  }

  /** A saída voltou sem fazer nada. Antes voltava calada, e ninguém via o que segurava a conta (24/12/2026). */
  private avisarSaidaParada(id: string, t: number, porque: string): void {
    const ha = t - (this.saidas[id] ?? t);
    if (ha < SAIDA_AVISO_S || this.saidaParadaAvisada.has(id)) return;
    this.saidaParadaAvisada.add(id);
    this.log.info(`${this.conta(id)?.email ?? id} está saindo de uso há ${Math.floor(ha / 60)} min e ainda não voltou ao cofre: ${porque}; sigo tentando`);
  }

  /** Depois que uma conta parada subiu ao cofre (o agente usa para dizer à nuvem que o login dela voltou a valer). */
  aposDevolver: (id: string) => Promise<void> = async () => undefined;

  /**
   * O login da conta em uso foi renovado (pelas sessões, ou pelo agente ao repor ou trocar): sobe a cópia nova ao cofre,
   * no máximo uma vez por minuto. A que não subiu (sem rede, posse vencida) tenta de novo.
   */
  async subirAtivaSePreciso(): Promise<void> {
    const ativa = this.trocador.ativaAtual;
    if (!ativa || !this.renovadas.has(ativa)) return;
    const c = this.conta(ativa);
    if (!c || (!c.proprio && !this.temPosse(ativa))) return;
    if (this.relogio.agora() - this.ultimaSubidaAtiva < 60) return;
    this.ultimaSubidaAtiva = this.relogio.agora();
    await this.devolver(ativa).catch(() => false);
  }
}
