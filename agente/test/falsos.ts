// Falsos dos testes: relógio, API das contas, programa do assistente, executor e nuvem. Nada aqui toca chaveiro,
// rede ou processo de verdade.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID, webcrypto } from "node:crypto";
import type { ApiContas, Janela, Perfil } from "../src/anthropic.js";
import type { Cli } from "../src/claudecli.js";
import { ROTULO } from "../src/codigo-do-login.js";
import type { AgenteOpenBot, OpenBot, PastaOpenBot } from "../src/openbot.js";
import { caminhos, type Caminhos } from "../src/config.js";
import type { Blob } from "../src/credenciais/blob.js";
import { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import { GuardaFalsa } from "../src/cofre/guarda.js";
import type { Executor, OpcoesIniciar, Processo, Resultado } from "../src/util/executor.js";
import { LogMemoria } from "../src/util/log.js";
import type { Relogio } from "../src/util/tempo.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import type {
  AgenteNuvem,
  ChavePublica,
  CofreNuvem,
  ComandoNuvem,
  EmpresaSeparada,
  EnvelopeChave,
  JanelaNuvem,
  LinhaTokens,
  LinhaUsoProvedor,
  MotivoPosse,
  MotivoRecusa,
  Nuvem,
  PedidoLigacao,
  PontoNuvem,
  RegraEmpresa,
  RespostaPrioridades,
  UsoContaNuvem,
  RespostaReceber,
  SessaoNuvem,
  TokenNuvem,
} from "../src/nuvem/tipos.js";
import { Agente } from "../src/agente.js";
import { modoAtualizar } from "../src/atualizar.js";
import { pendenteDaPublicacao } from "../src/completa.js";
import type { Sistema } from "../src/config.js";
import { novaChave } from "../src/cofre/cifra.js";
import { SEGREDO_COFRE } from "../src/cofre/guarda.js";

/** UUID de organização determinístico por letra, no formato que a nuvem aceita (0035). */
export const uuidDaOrg = (letra: string): string =>
  `00000000-0000-4000-8000-0000000000${(letra.charCodeAt(0) % 256).toString(16).padStart(2, "0")}`;

export const T0 = 1_800_000_000;

/** Token falso: a primeira letra diz de quem é ("A1" é da conta A). */
export function blob(tok: string, refresh = true, expiraEmS = 3600, agora = T0): Blob {
  const o: Record<string, unknown> = {
    accessToken: tok,
    expiresAt: (agora + expiraEmS) * 1000,
    subscriptionType: "max",
    rateLimitTier: "default_max_5x",
    scopes: ["user:inference"],
  };
  if (refresh) o.refreshToken = "r-" + tok;
  return { claudeAiOauth: o, organizationUuid: "org" } as Blob;
}

export class RelogioFalso implements Relogio {
  t = T0;
  ms = 0;
  tarefas: { quando: number; fn: () => void; cancelada: boolean }[] = [];

  agora() {
    return this.t;
  }
  agoraMs() {
    return this.t * 1000 + this.ms;
  }
  agendar(fn: () => void, ms: number) {
    const tarefa = { quando: this.agoraMs() + ms, fn, cancelada: false };
    this.tarefas.push(tarefa);
    return { cancelar: () => void (tarefa.cancelada = true) };
  }
  /** Dormir no relógio falso faz o tempo passar (sem esperar de verdade). */
  async dormir(ms = 0): Promise<void> {
    const alvo = this.agoraMs() + ms;
    this.t = Math.floor(alvo / 1000);
    this.ms = alvo % 1000;
    await new Promise((r) => setImmediate(r));
  }
  /** Avança o relógio e roda o que venceu (uma rodada). */
  async avancar(ms: number): Promise<void> {
    const alvo = this.agoraMs() + ms;
    this.t = Math.floor(alvo / 1000);
    this.ms = alvo % 1000;
    const vencidas = this.tarefas.filter((x) => !x.cancelada && x.quando <= alvo);
    this.tarefas = this.tarefas.filter((x) => !vencidas.includes(x));
    for (const x of vencidas) x.fn();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  }
}

export class ApiFalsa implements ApiContas {
  usos: Record<string, number> = {};
  statusUso: Record<string, number> = {};
  perfisPedidos = 0;
  usosPedidos: string[] = [];
  semRede = false;
  /** Tokens que a API recusa (login que não vale mais). */
  recusados = new Set<string>();

  async perfil(token: string) {
    this.perfisPedidos += 1;
    if (this.semRede) return { status: 0 };
    if (this.recusados.has(token)) return { status: 401 };
    const l = token[0]!;
    const perfil: Perfil = {
      accountUuid: `acc-${l}`,
      email: `${l.toLowerCase()}@exemplo.com`,
      orgUuid: uuidDaOrg(l),
      org: `Org ${l}`,
      orgTipo: "x",
      tier: "default_max_5x",
    };
    return { status: 200, perfil };
  }

  async uso(token: string) {
    const l = token[0]!;
    this.usosPedidos.push(token);
    if (this.statusUso[l]) return { status: this.statusUso[l]! };
    const janelas: Janela[] = [{ tipo: "five_hour", pct: this.usos[l] ?? 10, resetEm: T0 + 3600 }];
    return { status: 200, janelas };
  }
}

export class ProcessoFalso implements Processo {
  vivo = true;
  escrito: string[] = [];
  linhas: ((l: string) => void)[] = [];
  fins: ((c: number) => void)[] = [];
  escrever(t: string) {
    this.escrito.push(t);
    return this.vivo;
  }
  aoLinha(fn: (l: string) => void) {
    this.linhas.push(fn);
  }
  aoFim(fn: (c: number) => void) {
    this.fins.push(fn);
  }
  terminar() {
    this.fim(0);
  }
  emitir(l: string) {
    for (const fn of this.linhas) fn(l);
  }
  fim(c = 0) {
    if (!this.vivo) return;
    this.vivo = false;
    for (const fn of this.fins) fn(c);
  }
}

/** O OpenBot: quem é o chat principal de cada conversa e as continuações que o agente mandou. */
export class OpenBotFalso implements OpenBot {
  /** conversa do assistente -> agente cujo chat principal ela é agora */
  principais = new Map<string, string>();
  enviadas: { agente: string; texto: string; chave: string }[] = [];
  codigo = 0;
  chatPrincipal(sessao: string) {
    return this.principais.get(sessao) ?? null;
  }
  async continuar(agente: string, texto: string, chave: string) {
    this.enviadas.push({ agente, texto, chave });
    return this.codigo;
  }
  /** Os agentes que o banco do OpenBot teria (0.17.0) e quantas vezes ele foi lido. */
  lista: AgenteOpenBot[] = [];
  leituras = 0;
  agentes() {
    this.leituras++;
    return this.lista.map((a) => ({ ...a, ...(a.secoes ? { secoes: [...a.secoes] } : {}) }));
  }
  /** A barra lateral (0.22.0): sem as duas, o OpenBot falso é o de antes, sem pastas. */
  pastas?: () => PastaOpenBot[];
  barraEstado?: () => "ok" | "velha" | "sem_leitura";
  barraFalhaHaMs?: () => number | null;
}

export class CliFalsa implements Cli {
  renovacoes: string[] = [];
  /** O que cada renovação faz e responde (a saída do assistente diz se o login morreu); sem resposta, nada claro. */
  aoRenovar: ((pasta: string, tentativa: number) => unknown) | null = null;
  logins: { pasta: string; email: string | null; proc: ProcessoFalso }[] = [];
  retomadas: { sessao: string; cwd: string; rotina?: string; trilha?: { pasta: string; empresa: string } }[] = [];
  /** A versão que o `--version` responde (null: programa não achado). */
  versaoAtual: string | null = "2.1.293";
  /** Cada `claude update`: o que ele responde e para qual versão o programa vai. */
  atualizacoes: number = 0;
  aoAtualizar: () => { codigo: number; saida: string; erro: string; para?: string } = () => ({
    codigo: 0,
    saida: "Successfully updated from 2.1.293 to version 2.1.301",
    erro: "",
    para: "2.1.301",
  });
  /** O `claude update` só termina quando isto resolver (para os testes verem o "atualizando"). */
  segurarAtualizacao: Promise<void> | null = null;
  binario() {
    return "/falso/assistente";
  }
  async versao() {
    return this.versaoAtual;
  }
  /** A versão que o painel pediu em cada `claude update` (undefined: sem versão). */
  alvos: (string | undefined)[] = [];
  async atualizar(alvo?: string) {
    this.atualizacoes++;
    this.alvos.push(alvo);
    if (this.segurarAtualizacao) await this.segurarAtualizacao;
    const { para, ...r } = this.aoAtualizar();
    if (para) this.versaoAtual = para;
    return r;
  }
  async renovar(pasta: string, tentativa: 0 | 1) {
    this.renovacoes.push(pasta);
    const r = this.aoRenovar?.(pasta, tentativa);
    return r && typeof r === "object" && "codigo" in r ? (r as { codigo: number; saida: string; erro: string }) : undefined;
  }
  login(pasta: string, email: string | null) {
    const proc = new ProcessoFalso();
    this.logins.push({ pasta, email, proc });
    return proc;
  }
  retomar(sessao: string, cwd: string, _texto?: string, _saida?: number, rotina?: string, trilha?: { pasta: string; empresa: string }) {
    this.retomadas.push({ sessao, cwd, ...(rotina ? { rotina } : {}), ...(trilha ? { trilha } : {}) });
    return this.pidRetomada;
  }
  /** O número do processo que a próxima retomada devolve. */
  pidRetomada: number | undefined = undefined;
  /** As conversas que ainda têm processo vivo neste computador (o número dele). */
  vivas = new Map<string, number>();
  sessaoViva(sessao: string) {
    return this.vivas.get(sessao) ?? null;
  }
}

export class ExecutorFalso implements Executor {
  chamadas: { argv: string[]; entrada?: string; arvore?: boolean }[] = [];
  /** Processos iniciados (soltos ou não), com as opções: nada roda de verdade. */
  iniciados: { argv: string[]; op: OpcoesIniciar }[] = [];
  responder: (argv: string[], entrada?: string) => Resultado = () => ({ codigo: 0, saida: "", erro: "" });
  async rodar(argv: string[], op: { entrada?: string; arvore?: boolean } = {}) {
    this.chamadas.push({ argv, entrada: op.entrada, ...(op.arvore ? { arvore: true } : {}) });
    return this.responder(argv, op.entrada);
  }
  iniciar(argv: string[] = [], op: OpcoesIniciar = {}): Processo {
    this.iniciados.push({ argv, op });
    return new ProcessoFalso();
  }
}

export function pastaTemporaria(): { dir: string; c: Caminhos; limpar: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reveza-teste-"));
  const c = caminhos(path.join(dir, "home"), { REVEZA_HOME: path.join(dir, "home", ".reveza") });
  fs.mkdirSync(c.principalDir, { recursive: true });
  fs.writeFileSync(c.claudeJson, JSON.stringify({ oauthAccount: { emailAddress: "a@exemplo.com" }, outra: 1 }));
  return { dir, c, limpar: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// ------------------------------------------------------------------------------------------------ nuvem falsa

interface ContaNuvemF {
  id: string;
  email: string;
  /** O provedor da conta (0056): com o e-mail e a organização, identifica a conta. Sem ele, é 'claude'. */
  provedor?: "claude" | "agy";
  /** Organização do Claude (0035): junto com o e-mail, identifica a conta. */
  organizacaoId?: string | null;
  cofre: { cifrado: Buffer; nonce: Buffer; versao: number; expira_em: string | null } | null;
  precisaLogin?: boolean;
  /** O modelo da conta (0025); undefined imita a nuvem de antes, que não manda a chave. */
  modelo?: string | null;
}

/** As migrações que os pacotes de teste trazem (nuvem/migracoes) e que o banco falso já tem aplicadas. */
export const MIGRACOES_DO_PACOTE = ["0001_base.sql", "0099_permissoes.sql"];

/** O banco em memória, com as mesmas regras das funções agente_* (posse, atribuição, versão do cofre, comandos). */
export class BancoFalso {
  contas = new Map<string, ContaNuvemF>();
  posse = new Map<string, { pc: string; motivo: MotivoPosse; expira: number }>();
  atribuicao = new Map<string, { conta: string | null; versao: number; motivo: string }>();
  /** A atribuição do agy de cada computador (0057): uma por (computador, provedor), como a do Claude. */
  atribuicaoAgy = new Map<string, { conta: string | null; versao: number; motivo: string }>();
  /** Nuvem de antes da v3: o agente_ola não manda atribuicao_agy, e o agente segue no ciclo local do agy. */
  semProvedor = false;
  computadores = new Map<string, { nome: string; enxugar?: boolean }>();
  comandos: (ComandoNuvem & { pc: string; estado: string; http?: number; resposta?: unknown })[] = [];
  eventos: { tipo: string; texto: string; dados: unknown; pc: string }[] = [];
  janelas: (JanelaNuvem & { pc: string })[] = [];
  tokens = new Map<string, LinhaTokens>();
  /** O uso dos outros assistentes (0.30.0); `semUsoProvedores`: nuvem antes da 0074, sem a função. */
  usoProvedores = new Map<string, LinhaUsoProvedor>();
  semUsoProvedores = false;
  sessoes = new Map<string, SessaoNuvem>();
  agentesOpenBot = new Map<string, AgenteNuvem>();
  /** As pastas da barra do OpenBot de cada computador (0.22.0); `semSecoes`: nuvem antes da 0050, sem a função. */
  secoesOpenBot = new Map<string, PastaOpenBot[]>();
  semSecoes = false;
  /** Empresas separadas (0.18.0) e as regras delas, como o agente_empresas devolve. */
  empresas: EmpresaSeparada[] = [];
  regras: RegraEmpresa[] = [];
  /** A prioridade dos projetos deste computador (0.22.4), como o agente_prioridades devolve; `prioridadesErro`: a falha. */
  prioridades: RespostaPrioridades = { projetos: [], regras: [] };
  prioridadesErro: ErroNuvem | null = null;
  /** A leitura de uso que a nuvem tem de cada conta (0.25.1), como o agente_uso_contas devolve; `usoContasErro`: a falha. */
  usoContas: UsoContaNuvem[] = [];
  usoContasErro: ErroNuvem | null = null;
  /** Até quando vale o login de cada conta (0078), em milissegundos; `loginAteErro`: a falha (a nuvem de antes não tem a função). */
  loginAte = new Map<string, number>();
  loginAteErro: Error | null = null;
  /** A conta de cada trilha, por computador e empresa: o teste decide (o agente_trilhas de verdade escolhe). */
  trilhas = new Map<string, Map<string, { conta: string; versao: number; motivo: string }>>();
  /** As empresas pedidas na última chamada de cada computador. */
  trilhasPedidas = new Map<string, string[]>();
  ligacoes: { embrulho: Buffer; sal: Buffer; por: string; usada: boolean; expira: number }[] = [];
  /** Pedidos de computador novo (0019), por computador novo. */
  pedidos = new Map<string, PedidoFalso>();
  /** Computadores ainda pendentes (identidade criada pelo painel, sem a chave do cofre). */
  pendentes = new Set<string>();
  cofreImpressao: string | null = null;
  /** A vez de atualizar sozinho (config `atualizacao_vez` do banco). */
  vez: { pc: string; de: string; para: string; desde: number; estado: string } | null = null;
  versoes = new Map<string, string>();
  alertas: { texto: string; dados: Record<string, unknown> }[] = [];
  /** As contas que o painel removeu (contas_removidas, 0031). */
  removidas: { conta_id: string; email: string }[] = [];
  /** O registro das migrações aplicadas (reveza_migracoes): null = sem registro; o agente_migracoes devolve os nomes. */
  migracoes: string[] | null = [...MIGRACOES_DO_PACOTE];
  /** O resumo de cada uma (0.3.1); null = nuvem de antes, que só devolve os nomes. */
  hashesMigracoes: Record<string, string> | null = null;
  /** Nuvem de antes da 0.2.1: sem a função agente_migracoes. */
  semFuncaoMigracoes = false;
  config: Record<string, unknown> = { auto: false, modo: "limiar", aviso: 90, troca: 95, intervalo_s: 5, retomar_terminal: false };
  /** Os tokens cifrados da atualização completa (0021), como o banco guarda (o falso só confere o formato). */
  credenciais: { supabase?: TokenNuvem & { gravadoEm: string }; vercel?: TokenNuvem & { gravadoEm: string } } = {};
  /** A vez de publicar funções e painel (config `publicacao_vez`). */
  publicacaoVez: { pc: string; para: string; estado: string; desde: number; motivo?: string | null } | null = null;
  chamadas: { pc: string; fn: string; args: unknown[] }[] = [];
  agora = () => T0;
  foraDoAr = false;

  conta(email: string, organizacaoId?: string | null, provedor: "claude" | "agy" = "claude"): ContaNuvemF {
    let c = [...this.contas.values()].find(
      (x) => x.email === email && (x.provedor ?? "claude") === provedor && (organizacaoId == null || x.organizacaoId === organizacaoId),
    );
    if (!c && organizacaoId != null) {
      // linha de antes da 0035: sem o uuid da organização, é adotada pelo primeiro registro que a conhece
      c = [...this.contas.values()].find((x) => x.email === email && (x.provedor ?? "claude") === provedor && x.organizacaoId == null);
      if (c) c.organizacaoId = organizacaoId;
    }
    if (!c) {
      c = { id: randomUUID(), email, provedor, organizacaoId: organizacaoId ?? null, cofre: null };
      this.contas.set(c.id, c);
    }
    return c;
  }

  /** A marca do login guardado de cada computador (0076) e o número do último pedido dele. */
  guardados = new Map<string, { versao: number | null; ordem: number }>();
  /** Nuvem de antes da 0076: sem a função agente_login_guardado. */
  semLoginGuardado = false;

  atribuir(pc: string, conta: string | null, motivo = "teste") {
    const a = this.atribuicao.get(pc);
    // como o gatilho da 0076: a marca é da conta de agora, e o número do pedido fica
    const g = this.guardados.get(pc);
    if (g) g.versao = null;
    this.atribuicao.set(pc, { conta, versao: (a?.versao ?? 0) + 1, motivo });
  }

  atribuirAgy(pc: string, conta: string | null, motivo = "teste") {
    const a = this.atribuicaoAgy.get(pc);
    this.atribuicaoAgy.set(pc, { conta, versao: (a?.versao ?? 0) + 1, motivo });
  }

  donoDaPosse(conta: string): string | null {
    const p = this.posse.get(conta);
    return p && p.expira > this.agora() ? p.pc : null;
  }

  /** O cofre próprio (0.28.0), por `${conta}|${pc}`: o login próprio de cada computador. */
  proprios = new Map<string, { cifrado: Buffer; nonce: Buffer; versao: number; expira_em: string | null; precisa: boolean }>();

  /** Como a rvz_tem_login_proprio (0067): o computador tem login próprio válido da conta. */
  temProprio(conta: string, pc: string): boolean {
    const p = this.proprios.get(`${conta}|${pc}`);
    return !!p && !p.precisa;
  }
}

export interface PedidoFalso {
  publica: ChavePublica | null;
  aprovador: string | null;
  aprovadorEm: number | null;
  idioma?: "pt-BR" | "en";
  pedidoEm: number | null;
  expira: number;
  envelope: EnvelopeChave | null;
  entreguePor: string | null;
  lido: boolean;
  recusado: MotivoRecusa | null;
}

const mesmaChave = (a: ChavePublica | null, b: ChavePublica | null) => !!a && !!b && a.x === b.x && a.y === b.y;

export class NuvemFalsa implements Nuvem {
  constructor(
    public banco: BancoFalso,
    public pc: string = randomUUID(),
  ) {}

  private registrarChamada(fn: string, ...args: unknown[]) {
    if (this.banco.foraDoAr) throw new ErroNuvem("fetch failed", true);
    this.banco.chamadas.push({ pc: this.pc, fn, args });
  }

  async registrar(nome: string) {
    this.registrarChamada("registrar", nome);
    // as regras do agente_registrar (0019): pendente só entra depois de ler a chave entregue (menos a primeira)
    if (this.banco.pendentes.has(this.pc) && this.banco.cofreImpressao && !this.banco.pedidos.get(this.pc)?.lido) {
      throw new ErroNuvem("agente_registrar: este computador ainda não recebeu a chave do cofre", false, "42501");
    }
    this.banco.pendentes.delete(this.pc);
    this.banco.computadores.set(this.pc, { ...this.banco.computadores.get(this.pc), nome });
    return { computador_id: this.pc };
  }

  async ola(versao: string, diagnostico: Record<string, unknown> | null, contaLocal: string | null, organizacaoId: string | null,
    provedores?: string[] | null) {
    this.registrarChamada("ola", versao, diagnostico, contaLocal, organizacaoId, provedores);
    const b = this.banco;
    b.versoes.set(this.pc, versao);
    // como o agente_ola (0025/0057): renova só a posse de uso das contas atribuídas (a do Claude e a do agy);
    // a de uma conta que saiu vence sozinha
    const atribuidas = [b.atribuicao.get(this.pc)?.conta, b.atribuicaoAgy.get(this.pc)?.conta];
    for (const [conta, p] of b.posse) if (p.pc === this.pc && p.motivo === "uso" && atribuidas.includes(conta)) p.expira = b.agora() + 120;
    if (!b.atribuicao.has(this.pc) && contaLocal) {
      const contas = [...b.contas.values()];
      const c = contas.find(
        (x) => x.email === contaLocal.toLowerCase() && (organizacaoId == null || x.organizacaoId === organizacaoId),
      ) ?? contas.find((x) => x.email === contaLocal.toLowerCase() && x.organizacaoId == null);
      if (c && ![...b.atribuicao.values()].some((a) => a.conta === c.id)) b.atribuicao.set(this.pc, { conta: c.id, versao: 1, motivo: "conta que já estava no computador" });
    }
    const a = b.atribuicao.get(this.pc);
    const agy = b.atribuicaoAgy.get(this.pc);
    return {
      computador_id: this.pc,
      atribuicao: a && a.conta ? this.atribuicaoDe(a.conta, a.versao, a.motivo) : null,
      // nuvem de antes da v3 não manda o campo: o agente nem fica sabendo que ela poderia decidir pelo agy
      ...(b.semProvedor ? {} : { atribuicao_agy: agy && agy.conta ? this.atribuicaoDe(agy.conta, agy.versao, agy.motivo) : null }),
      config: { ...b.config },
      comandos: b.comandos.filter((c) => c.pc === this.pc && c.estado === "pendente").map(({ id, acao, corpo }) => ({ id, acao, corpo })),
      ligacao_pendente: b.ligacoes.some((l) => !l.usada && l.expira > b.agora()),
      ligacoes: this.abertos(),
      enxugar: b.computadores.get(this.pc)?.enxugar === true,
      trilhas: b.empresas.length > 0,
    };
  }

  async empresas() {
    this.registrarChamada("empresas");
    return { empresas: this.banco.empresas.map((e) => ({ ...e })), regras: this.banco.regras.map((r) => ({ ...r })) };
  }

  async prioridades() {
    this.registrarChamada("prioridades");
    if (this.banco.prioridadesErro) throw this.banco.prioridadesErro;
    const p = this.banco.prioridades;
    return { projetos: p.projetos.map((x) => ({ ...x })), regras: p.regras.map((r) => ({ ...r })) };
  }

  async usoDasContas() {
    this.registrarChamada("usoContas");
    if (this.banco.usoContasErro) throw this.banco.usoContasErro;
    return this.banco.usoContas.map((c) => ({ ...c, janelas: c.janelas.map((j) => ({ ...j })) }));
  }

  // como a agente_login_ate (0078): só a data do login de agora
  async loginAte(lista: { conta_id: string; versao: string; ate: string }[]) {
    this.registrarChamada("loginAte", lista.map((l) => ({ ...l })));
    const b = this.banco;
    if (b.loginAteErro) throw b.loginAteErro;
    for (const l of lista) if (String(b.contas.get(l.conta_id)?.cofre?.versao) === l.versao) b.loginAte.set(l.conta_id, Date.parse(l.ate));
    return { ok: true };
  }

  /** A nuvem responde que a conta em uso já não é da unidade (ela decidiu outra antes de o agente saber). */
  recusarTrava = false;
  /** A conta que a nuvem diz ter olhado para responder à trava. */
  contaDaTrava: string | undefined = undefined;

  async segurarPrincipal(empresas: string[]) {
    this.registrarChamada("segurarPrincipal", empresas);
    const unidades = this.recusarTrava ? [] : empresas;
    return { ok: true, segura: unidades.length > 0, unidades, ...(this.contaDaTrava ? { conta: this.contaDaTrava } : {}) };
  }

  async trilhas(empresas: string[]) {
    this.registrarChamada("trilhas", empresas);
    const b = this.banco;
    b.trilhasPedidas.set(this.pc, [...empresas]);
    const minhas = b.trilhas.get(this.pc) ?? new Map();
    // como o agente_trilhas: só as pedidas seguem com conta, e a posse de uso delas se renova
    for (const e of [...minhas.keys()]) if (!empresas.includes(e)) minhas.delete(e);
    b.trilhas.set(this.pc, minhas);
    const r = [];
    for (const [empresa, x] of minhas) {
      const p = b.posse.get(x.conta);
      if (p?.pc === this.pc && p.motivo === "uso") p.expira = b.agora() + 120;
      r.push({ empresa, ...this.atribuicaoDe(x.conta, x.versao, x.motivo) });
    }
    return { ok: true, trilhas: r };
  }

  private atribuicaoDe(conta: string, versao: number, motivo: string) {
    const c = this.banco.contas.get(conta);
    const r: { conta_id: string; email: string | null; versao: number; motivo: string; modelo?: string | null } =
      { conta_id: conta, email: c?.email ?? null, versao, motivo };
    if (c && c.modelo !== undefined) r.modelo = c.modelo;
    return r;
  }

  private abertos(): PedidoLigacao[] {
    const b = this.banco;
    return [...b.pedidos.entries()]
      .filter(([id, p]) => id !== this.pc && b.pendentes.has(id) && p.publica && !p.entreguePor && !p.recusado && p.expira > b.agora())
      .map(([id, p]) => ({
        computador_id: id,
        publica: p.publica!,
        pedido_em: new Date(p.pedidoEm! * 1000).toISOString(),
        expira_em: new Date(p.expira * 1000).toISOString(),
        para_mim: p.aprovador === this.pc,
        aprovador_em: p.aprovadorEm ? new Date(p.aprovadorEm * 1000).toISOString() : null,
        idioma: p.idioma ?? "pt-BR",
      }));
  }

  /** O painel escolhe onde a janela abre (painel_ligacao_aprovador). */
  escolherAprovador(novo: string, aprovador: string, idioma: "pt-BR" | "en" = "pt-BR") {
    const b = this.banco;
    const p = b.pedidos.get(novo) ?? { publica: null, aprovador: null, aprovadorEm: null, pedidoEm: null, expira: 0, envelope: null, entreguePor: null, lido: false, recusado: null };
    p.aprovador = aprovador;
    p.aprovadorEm = b.agora();
    p.idioma = idioma;
    b.pedidos.set(novo, p);
  }

  async ligacaoPedir(publica: ChavePublica) {
    this.registrarChamada("ligacaoPedir");
    const b = this.banco;
    if (!b.pendentes.has(this.pc)) throw new ErroNuvem("agente_ligacao_pedir: este computador já entrou na instalação", false, "42501");
    const p = b.pedidos.get(this.pc) ?? { publica: null, aprovador: null, aprovadorEm: null, pedidoEm: null, expira: 0, envelope: null, entreguePor: null, lido: false, recusado: null };
    if (!p.publica && !p.recusado && !p.entreguePor) Object.assign(p, { publica, pedidoEm: b.agora(), expira: b.agora() + 600 });
    else if (!mesmaChave(p.publica, publica)) throw new ErroNuvem("agente_ligacao_pedir: este código de acesso já pediu para entrar uma vez: gere outro no painel", false, "42501");
    b.pedidos.set(this.pc, p);
    return { computador_id: this.pc, expira_em: new Date(p.expira * 1000).toISOString() };
  }

  async ligacaoReceber(): Promise<RespostaReceber> {
    this.registrarChamada("ligacaoReceber");
    const b = this.banco;
    const p = b.pedidos.get(this.pc);
    const r: RespostaReceber = { estado: "sem_pedido", envelope: null, impressao: null, motivo: null, expira_em: null, aprovador: null };
    if (!p?.publica) return r;
    if (p.recusado) return { ...r, estado: "recusado", motivo: p.recusado };
    if (p.lido) return { ...r, estado: "lido" };
    if (p.envelope) {
      const envelope = p.envelope;
      p.envelope = null;
      p.lido = true;
      return { ...r, estado: "entregue", envelope, impressao: b.cofreImpressao };
    }
    if (p.expira <= b.agora()) return { ...r, estado: "vencido" };
    const aprovador = p.aprovador ? (b.computadores.get(p.aprovador)?.nome ?? null) : null;
    return { ...r, estado: "esperando", expira_em: new Date(p.expira * 1000).toISOString(), aprovador };
  }

  async ligacoesAbertas() {
    this.registrarChamada("ligacoesAbertas");
    return this.abertos();
  }

  async ligacaoEntregar(computadorId: string, publica: ChavePublica, envelope: EnvelopeChave) {
    this.registrarChamada("ligacaoEntregar", computadorId);
    const b = this.banco;
    const abertos = this.abertos();
    if (abertos.length > 1) {
      for (const a of abertos) b.pedidos.get(a.computador_id)!.recusado = "dois_pedidos";
      return { ok: false, erro: "dois pedidos de ligação ao mesmo tempo: recusei os dois; gere de novo no painel" };
    }
    const p = b.pedidos.get(computadorId);
    if (!p?.publica || computadorId === this.pc) return { ok: false, erro: "pedido desconhecido" };
    if (!mesmaChave(p.publica, publica)) return { ok: false, erro: "a chave do pedido não é a que foi conferida" };
    if (p.entreguePor || p.recusado) return { ok: false, erro: "pedido já fechado" };
    if (p.expira <= b.agora()) return { ok: false, erro: "pedido vencido" };
    Object.assign(p, { envelope, entreguePor: this.pc });
    return { ok: true, erro: null };
  }

  async ligacaoRecusar(computadorId: string, motivo: MotivoRecusa) {
    this.registrarChamada("ligacaoRecusar", computadorId, motivo);
    const p = this.banco.pedidos.get(computadorId);
    if (!p?.publica || p.entreguePor || p.recusado || computadorId === this.pc) return { ok: false };
    Object.assign(p, { recusado: motivo, envelope: null });
    return { ok: true };
  }

  async pegarPosse(contaId: string, motivo: MotivoPosse, segundos: number) {
    this.registrarChamada("pegarPosse", contaId, motivo, segundos);
    const b = this.banco;
    // como a 0039: a conta da principal ou a de uma trilha deste computador
    const naTrilha = (pc: string) => [...(b.trilhas.get(pc)?.values() ?? [])].some((x) => x.conta === contaId);
    // como a 0068: quem tem o login próprio da conta nunca pega a posse do comum; a linha própria de outro não barra
    if (b.temProprio(contaId, this.pc)) return { ok: false, erro: "este computador usa o login próprio desta conta", cofre: null };
    if (motivo === "uso" && b.atribuicao.get(this.pc)?.conta !== contaId && b.atribuicaoAgy.get(this.pc)?.conta !== contaId && !naTrilha(this.pc)) {
      return { ok: false, erro: "a nuvem não atribuiu esta conta a este computador", cofre: null };
    }
    if (
      motivo !== "uso" &&
      ([...b.atribuicao.entries()].some(([pc, a]) => pc !== this.pc && a.conta === contaId && !b.temProprio(contaId, pc)) ||
        [...b.trilhas.keys()].some((pc) => pc !== this.pc && naTrilha(pc)))
    ) {
      return { ok: false, erro: "conta em uso por outro computador", cofre: null };
    }
    const dono = b.donoDaPosse(contaId);
    if (dono && dono !== this.pc) return { ok: false, erro: "conta com outro computador", cofre: null };
    b.posse.set(contaId, { pc: this.pc, motivo, expira: b.agora() + segundos });
    const c = b.contas.get(contaId);
    const cofre: CofreNuvem | null = c?.cofre ? { ...c.cofre } : null;
    return { ok: true, erro: null, cofre };
  }

  async devolverCofre(contaId: string, cifrado: Buffer, nonce: Buffer, versaoAnterior: number, expiraEm: string | null) {
    this.registrarChamada("devolverCofre", contaId, versaoAnterior);
    const b = this.banco;
    if (b.donoDaPosse(contaId) !== this.pc) return { ok: false, versao: null, erro: "sem posse da conta" };
    const c = b.contas.get(contaId)!;
    const atual = c.cofre?.versao ?? 0;
    if (atual !== versaoAnterior) return { ok: false, versao: atual, erro: "versão do cofre mudou" };
    c.cofre = { cifrado, nonce, versao: versaoAnterior + 1, expira_em: expiraEm };
    return { ok: true, versao: versaoAnterior + 1, erro: null };
  }

  async soltarPosse(contaId: string) {
    this.registrarChamada("soltarPosse", contaId);
    if (this.banco.posse.get(contaId)?.pc === this.pc) this.banco.posse.delete(contaId);
    return { ok: true };
  }

  async registrarConta(email: string, organizacao: string | null, _p: string | null, _n: string | null, cifrado: Buffer, nonce: Buffer, expiraEm: string | null, organizacaoId: string | null, _accountUuid: string | null, provedor: "claude" | "agy" = "claude") {
    this.registrarChamada("registrarConta", email, organizacao, organizacaoId, provedor);
    const b = this.banco;
    const c = b.conta(email.toLowerCase(), organizacaoId, provedor);
    if (!c.organizacaoId && organizacaoId) c.organizacaoId = organizacaoId;
    // como a 0068: a conta atribuída a outro computador pelo login comum, ou com a posse dele, não muda daqui
    const dono = b.donoDaPosse(c.id) ?? [...b.atribuicao].find(([pc, a]) => pc !== this.pc && a.conta === c.id && !b.temProprio(c.id, pc))?.[0];
    if (dono && dono !== this.pc) return { ok: false, conta_id: null, versao: null, erro: "conta com outro computador agora; tente de novo em instantes" };
    const versao = (c.cofre?.versao ?? 0) + 1;
    c.cofre = { cifrado, nonce, versao, expira_em: expiraEm };
    c.precisaLogin = false;
    return { ok: true, conta_id: c.id, versao, erro: null };
  }

  async relatarUso(janelas: JanelaNuvem[], _historico: PontoNuvem[]) {
    this.registrarChamada("relatarUso", janelas);
    for (const j of janelas) {
      const p = this.banco.posse.get(j.conta_id);
      const proprio = this.banco.temProprio(j.conta_id, this.pc);
      if (proprio || (p?.pc === this.pc && p.expira > this.banco.agora() - 60)) this.banco.janelas.push({ ...j, pc: this.pc });
    }
    return { ok: true };
  }

  async relatarTokens(linhas: LinhaTokens[], sessoes: SessaoNuvem[]) {
    this.registrarChamada("relatarTokens", linhas.length, sessoes.length);
    for (const l of linhas) this.banco.tokens.set(`${l.hora}|${l.conta_id}|${this.pc}|${l.projeto}|${l.pasta}|${l.modelo}`, l);
    for (const s of sessoes) this.banco.sessoes.set(s.id, s);
    return { ok: true };
  }

  async relatarUsoProvedores(linhas: LinhaUsoProvedor[]) {
    this.registrarChamada("relatarUsoProvedores", linhas.length);
    if (this.banco.semUsoProvedores) throw new ErroNuvem("Could not find the function public.agente_relatar_uso_provedores", false, "PGRST202");
    for (const l of linhas) this.banco.usoProvedores.set(`${l.hora}|${this.pc}|${l.provedor}|${l.projeto}|${l.pasta}|${l.modelo}`, l);
    return { ok: true };
  }

  async relatarAgentes(lista: AgenteNuvem[]) {
    this.registrarChamada("relatarAgentes", lista.length);
    for (const a of lista) this.banco.agentesOpenBot.set(`${this.pc}|${a.pasta}`, a);
    return { ok: true };
  }

  async relatarSecoes(lista: PastaOpenBot[]) {
    this.registrarChamada("relatarSecoes", lista.length);
    if (this.banco.semSecoes) throw new ErroNuvem("Could not find the function public.agente_relatar_secoes", false, "PGRST202");
    this.banco.secoesOpenBot.set(this.pc, lista.map((s) => ({ ...s })));
    return { ok: true };
  }

  async limite(contaId: string, sessao: string | null) {
    this.registrarChamada("limite", contaId, sessao);
    const a = this.banco.atribuicao.get(this.pc);
    return { ok: true, trocou: a?.conta !== contaId, versao: a?.versao ?? null };
  }

  async semModelo(contaId: string, modelo: string, sessao: string | null) {
    this.registrarChamada("semModelo", contaId, modelo, sessao);
    const a = this.banco.atribuicao.get(this.pc);
    return { ok: true, trocou: a?.conta !== contaId, versao: a?.versao ?? null };
  }

  async contasRemovidas() {
    this.registrarChamada("contasRemovidas");
    return [...this.banco.removidas];
  }

  async reservarComando(id: number) {
    this.registrarChamada("reservarComando", id);
    const c = this.banco.comandos.find((x) => x.id === id && x.pc === this.pc && x.estado === "pendente");
    if (!c) return { ok: false, comando: null };
    c.estado = "reservado";
    return { ok: true, comando: { id: c.id, acao: c.acao, corpo: c.corpo } };
  }

  async responderComando(id: number, http: number, resposta: Record<string, unknown>) {
    this.registrarChamada("responderComando", id, http);
    const c = this.banco.comandos.find((x) => x.id === id && x.estado === "reservado");
    if (!c) return { ok: false };
    Object.assign(c, { estado: http >= 200 && http < 300 ? "feito" : "recusado", http, resposta });
    return { ok: true };
  }

  async evento(tipo: string, texto: string, dados: Record<string, unknown>) {
    this.registrarChamada("evento", tipo);
    if (!["troca", "aviso", "limite", "retomada", "conexao", "erro", "info", "alerta"].includes(tipo)) throw new Error("tipo inválido");
    this.banco.eventos.push({ tipo, texto, dados, pc: this.pc });
    return { ok: true };
  }

  async marcarLogin(contaId: string, precisa: boolean) {
    this.registrarChamada("marcarLogin", contaId, precisa);
    const b = this.banco;
    // como a 0068: sem a posse e com o login próprio desta conta aqui, só marca o próprio (o comum é de outro computador)
    const proprio = b.proprios.get(`${contaId}|${this.pc}`);
    if (b.donoDaPosse(contaId) !== this.pc && proprio) {
      proprio.precisa = precisa;
      const a = b.atribuicao.get(this.pc);
      if (precisa && a?.conta === contaId) b.atribuicao.set(this.pc, { conta: null, versao: a.versao + 1, motivo: "o login próprio desta conta caiu" });
      return { ok: true };
    }
    const naMao = b.donoDaPosse(contaId) === this.pc || b.atribuicao.get(this.pc)?.conta === contaId;
    const c = b.contas.get(contaId);
    if (!naMao || !c) return { ok: false };
    c.precisaLogin = precisa;
    return { ok: true };
  }

  async gravarLoginProprio(contaId: string, cifrado: Buffer, nonce: Buffer, versaoAnterior: number, expiraEm: string | null,
                           organizacaoId: string | null = null) {
    this.registrarChamada("gravarLoginProprio", contaId, versaoAnterior, organizacaoId);
    const b = this.banco;
    // como a agente_gravar_login_proprio (0068)
    const conta = b.contas.get(contaId);
    if (!conta) return { ok: false, versao: null, erro: "conta desconhecida" };
    if (conta.organizacaoId && organizacaoId && conta.organizacaoId !== organizacaoId) {
      return { ok: false, versao: null, erro: "o login é de outra organização" };
    }
    if (b.donoDaPosse(contaId) === this.pc) return { ok: false, versao: null, erro: "a conta está em uso aqui pelo login comum" };
    const chave = `${contaId}|${this.pc}`;
    const atual = b.proprios.get(chave)?.versao ?? 0;
    if (atual !== versaoAnterior) return { ok: false, versao: atual, erro: "versão do login próprio mudou" };
    b.proprios.set(chave, { cifrado, nonce, versao: versaoAnterior + 1, expira_em: expiraEm, precisa: false });
    return { ok: true, versao: versaoAnterior + 1, erro: null };
  }

  async marcarLoginProprio(contaId: string, precisa: boolean) {
    this.registrarChamada("marcarLoginProprio", contaId, precisa);
    const p = this.banco.proprios.get(`${contaId}|${this.pc}`);
    if (!p) return { ok: false, erro: "sem login próprio desta conta neste computador" };
    p.precisa = precisa;
    // como a 0068: caído e em uso aqui, a conta sai deste computador (a decisão escolhe outra)
    const a = this.banco.atribuicao.get(this.pc);
    if (precisa && a?.conta === contaId) this.banco.atribuicao.set(this.pc, { conta: null, versao: a.versao + 1, motivo: "o login próprio desta conta caiu" });
    return { ok: true, erro: null };
  }

  /** A resposta do próximo pedido se perde na rede: a nuvem fez, e o agente não fica sabendo. */
  perderResposta = false;

  async loginGuardado(contaId: string, versao: number, guardado: boolean, ordem: number) {
    this.registrarChamada("loginGuardado", contaId, versao, guardado, ordem);
    const b = this.banco;
    if (b.semLoginGuardado) throw new ErroNuvem("Could not find the function public.agente_login_guardado", false, "PGRST202");
    // como a agente_login_guardado (0076)
    if (b.atribuicao.get(this.pc)?.conta !== contaId) return { ok: false, versao: null, ordem: null, erro: "a conta não é mais deste computador" };
    const g = b.guardados.get(this.pc);
    if (g && ordem <= g.ordem) return { ok: false, versao: null, ordem: g.ordem, erro: "pedido antigo" };
    const doCofre = b.contas.get(contaId)?.cofre?.versao ?? null;
    let erro: string | null = null;
    if (guardado) {
      if (b.config.ceder_dormindo !== true) erro = "desligado";
      else if (b.proprios.has(`${contaId}|${this.pc}`)) erro = "este computador usa o login próprio desta conta";
      else if (doCofre === null || versao !== doCofre) erro = "versão do cofre mudou";
      else if (b.donoDaPosse(contaId) !== this.pc) erro = "sem posse";
    }
    b.guardados.set(this.pc, { versao: guardado && !erro ? doCofre : null, ordem });
    if (this.perderResposta) {
      this.perderResposta = false;
      throw new ErroNuvem("fetch failed", true);
    }
    return { ok: !erro, versao: doCofre, ordem, erro };
  }

  async ligacaoPublicar(embrulho: Buffer, sal: Buffer) {
    this.registrarChamada("ligacaoPublicar");
    for (const l of this.banco.ligacoes) l.usada = true;
    this.banco.ligacoes.push({ embrulho, sal, por: this.pc, usada: false, expira: this.banco.agora() + 600 });
    return { ok: true, expira_em: new Date((this.banco.agora() + 600) * 1000).toISOString() };
  }

  async cofreImpressao(impressao: string | null) {
    this.registrarChamada("cofreImpressao");
    if (impressao && !this.banco.cofreImpressao) this.banco.cofreImpressao = impressao;
    return this.banco.cofreImpressao ?? null;
  }

  async ligacaoBuscar() {
    this.registrarChamada("ligacaoBuscar");
    const l = this.banco.ligacoes.find((x) => !x.usada && x.expira > this.banco.agora() && x.por !== this.pc);
    if (!l) return null;
    l.usada = true;
    return { embrulho: l.embrulho, sal: l.sal };
  }

  async horaDoServidor() {
    return this.banco.agora();
  }

  /** As mesmas regras do agente_vez_de_atualizar (0018; desde a 0020, nos dois jeitos ligados). */
  async vezDeAtualizar(de: string, para: string) {
    this.registrarChamada("vezDeAtualizar", de, para);
    const b = this.banco;
    if (modoAtualizar(b.config.atualizar_sozinho) === "desligada") return { pode: false, motivo: "desligado" };
    const v = b.vez;
    if (v?.estado === "falhou") return { pode: false, motivo: "falhou" };
    if (v?.estado === "em_andamento") {
      if (v.pc === this.pc) return { pode: false, motivo: "em_andamento" };
      if (b.versoes.get(v.pc) !== v.para) {
        if (b.agora() - v.desde <= 45 * 60) return { pode: false, motivo: "outro" };
        v.estado = "falhou";
        b.alertas.push({ texto: "não voltou na versão nova em 45 minutos", dados: { motivo: "atualizacao_falhou", computador: v.pc, para: v.para } });
        return { pode: false, motivo: "falhou" };
      }
    }
    b.vez = { pc: this.pc, de, para, desde: b.agora(), estado: "em_andamento" };
    return { pode: true, motivo: null };
  }

  /** O agente_migracoes (0020): nomes e resumos; nuvem antiga não tem a função (o PostgREST responde PGRST202). */
  async migracoesAplicadas() {
    this.registrarChamada("migracoesAplicadas");
    if (this.banco.semFuncaoMigracoes) throw new ErroNuvem("agente_migracoes: Could not find the function public.agente_migracoes", false, "PGRST202");
    return this.banco.migracoes ? { nomes: [...this.banco.migracoes], hashes: this.banco.hashesMigracoes ? { ...this.banco.hashesMigracoes } : null } : null;
  }

  async credenciaisGuardar(supabase: TokenNuvem, vercel: TokenNuvem, impressao: string) {
    this.registrarChamada("credenciaisGuardar", supabase, vercel, impressao);
    const b = this.banco;
    if (b.cofreImpressao !== impressao) throw new ErroNuvem("agente_credenciais_guardar: a chave do cofre deste computador não é a da instalação", false, "P0001");
    const em = new Date(b.agora() * 1000).toISOString();
    b.credenciais = { supabase: { ...supabase, gravadoEm: em }, vercel: { ...vercel, gravadoEm: em } };
    b.config.atualizacao_completa = { ligada: true, em, computador: this.pc };
    b.publicacaoVez = null;
    return { ok: true };
  }

  async credenciaisLer() {
    this.registrarChamada("credenciaisLer");
    const c = this.banco.credenciais;
    return { supabase: c.supabase ? { ...c.supabase } : null, vercel: c.vercel ? { ...c.vercel } : null };
  }

  async painelPublicacao() {
    this.registrarChamada("painelPublicacao");
    const p = this.banco.config.painel_publicacao as { projeto?: string; equipe?: string | null } | undefined;
    return p?.projeto ? { projeto: p.projeto, equipe: p.equipe ?? null } : null;
  }

  async credenciaisApagar() {
    this.registrarChamada("credenciaisApagar");
    this.banco.credenciais = {};
    this.banco.config.atualizacao_completa = { ligada: false, computador: this.pc };
    this.banco.publicacaoVez = null;
    return { ok: true };
  }

  /** As regras do agente_vez_de_publicar (0021). */
  async vezDePublicar(para: string) {
    this.registrarChamada("vezDePublicar", para);
    const b = this.banco;
    const nao = (motivo: string) => ({ pode: false, motivo, funcoes: false, painel: false });
    if (!b.credenciais.supabase || !b.credenciais.vercel) return nao("desligada");
    const p = pendenteDaPublicacao(b.config);
    if (p.versao !== para) return nao("nuvem");
    if (!p.funcoes && !p.painel) return nao("em_dia");
    const v = b.publicacaoVez;
    if (v && v.para === para && v.estado === "falhou") return nao("falhou");
    if (v && v.estado === "em_andamento" && v.pc !== this.pc) {
      if (b.agora() - v.desde <= 45 * 60) return nao("outro");
      v.estado = "falhou";
      return nao("falhou");
    }
    b.publicacaoVez = { pc: this.pc, para, estado: "em_andamento", desde: b.agora() };
    b.config.publicacao_vez = { computador: this.pc, para, estado: "em_andamento" };
    return { pode: true, motivo: null, funcoes: p.funcoes, painel: p.painel };
  }

  async resultadoPublicacao(para: string, estado: "concluida" | "falhou", motivo: string | null) {
    this.registrarChamada("resultadoPublicacao", para, estado, motivo);
    const b = this.banco;
    const v = b.publicacaoVez;
    if (!v || v.pc !== this.pc || v.para !== para || v.estado !== "em_andamento") return { ok: false };
    v.estado = estado;
    v.motivo = motivo;
    b.config.publicacao_vez = { computador: this.pc, para, estado, motivo };
    if (estado === "concluida") b.config.publicado = { funcoes: para, painel: para };
    else b.alertas.push({ texto: motivo ?? "", dados: { motivo: "atualizacao_falhou", parte: "publicacao", computador: this.pc, para } });
    return { ok: true };
  }

  async resultadoAtualizacao(para: string, estado: "concluida" | "falhou" | "nao_comecou", motivo: string | null) {
    this.registrarChamada("resultadoAtualizacao", para, estado, motivo);
    const b = this.banco;
    if (!b.vez || b.vez.pc !== this.pc || b.vez.para !== para || b.vez.estado !== "em_andamento") return { ok: false };
    if (estado === "nao_comecou") b.vez = null;
    else b.vez.estado = estado;
    if (estado === "falhou") b.alertas.push({ texto: motivo ?? "", dados: { motivo: "atualizacao_falhou", computador: this.pc, para } });
    return { ok: true };
  }
}

// ------------------------------------------------------------------------------------------------ agente montado

export interface Montado {
  agente: Agente;
  cred: CredenciaisFalsas;
  api: ApiFalsa;
  cli: CliFalsa;
  relogio: RelogioFalso;
  log: LogMemoria;
  guarda: GuardaFalsa;
  c: Caminhos;
  limpar: () => void;
}

export async function montar(
  opcoes: {
    nuvem?: Nuvem | null;
    sombra?: boolean;
    chave?: Buffer | null;
    cred?: CredenciaisFalsas;
    sistema?: Sistema;
    relogio?: RelogioFalso;
    exec?: Executor;
    diagnostico?: () => Promise<Record<string, unknown>>;
    consertar?: () => Promise<{ diagnostico: Record<string, unknown>; resumo: string; corrigidos?: number; naoDeu?: number }>;
    versoes?: import("../src/atualizar.js").FonteVersoes;
    /** O projeto do Supabase (do endereço da nuvem): sem ele, o agente não publica funções e painel. */
    refNuvem?: string | null;
    /** A memória do computador (sem ela, a troca não espera memória). */
    memoria?: () => Promise<import("../src/memoria.js").Memoria | null>;
    /** Mexe nos arquivos antes de o agente nascer (um estado.json estragado, uma cópia boa). */
    antes?: (c: Caminhos) => void;
    /** O OpenBot deste computador (sem ele, conversa de agente do OpenBot não continua). */
    openbot?: OpenBotFalso;
    /** O treino de troca (sem ele, o agente não treina). */
    treino?: () => Promise<import("../src/doctor.js").Conferencia>;
    /** A busca de segredo nos registros (sem ela, o agente não procura). */
    registros?: () => Promise<import("../src/doctor.js").Conferencia>;
    /** A barra do Mac (0.24.0): com ela, o ciclo grava o retrato em `barra.json` na pasta do Reveza. */
    barra?: boolean;
    /** O agy está neste computador? (0.25.0) Sem: os testes contam com ele instalado. */
    temAgy?: () => boolean;
  } = {},
): Promise<Montado> {
  const tmp = pastaTemporaria();
  opcoes.antes?.(tmp.c);
  const cred = opcoes.cred ?? new CredenciaisFalsas();
  const api = new ApiFalsa();
  const cli = new CliFalsa();
  const relogio = opcoes.relogio ?? new RelogioFalso();
  const log = new LogMemoria();
  const guarda = new GuardaFalsa();
  const chave = opcoes.chave === undefined ? novaChave() : opcoes.chave;
  if (chave) await guarda.gravar(SEGREDO_COFRE, chave.toString("base64"));
  const agente = new Agente({
    c: tmp.c,
    sistema: opcoes.sistema ?? "macos",
    cred,
    api,
    cli,
    relogio,
    log,
    guarda,
    nuvem: opcoes.nuvem ?? null,
    sombra: !!opcoes.sombra,
    porta: 0,
    sorteio: (xs) => xs[xs.length - 1]!,
    aleatorio: () => 0.5,
    exec: opcoes.exec,
    // os testes do agy contam com ele instalado; quem testa o computador sem o agy diz `temAgy: () => false`
    temAgy: opcoes.temAgy ?? (() => true),
    diagnostico: opcoes.diagnostico,
    consertar: opcoes.consertar,
    versoes: opcoes.versoes,
    node: "/falso/node",
    ambienteDoInstalador: { PATH: "/falso/bin" },
    refNuvem: opcoes.refNuvem ?? null,
    memoria: opcoes.memoria,
    openbot: opcoes.openbot ?? null,
    treino: opcoes.treino,
    registros: opcoes.registros,
    barra: opcoes.barra ? path.join(tmp.c.base, "barra.json") : undefined,
  });
  // O código de uma conta é sorteado, e o JavaScript põe na frente os que só têm números: 2 em cada 100 vezes, a ordem em
  // que o agente lê as contas mudava, e o teste que conta com ela falhava à toa.
  for (const t of [agente.trocador, agente.trocadorAgy]) {
    const sortear = t.novoId.bind(t);
    t.novoId = () => {
      for (;;) {
        const id = sortear();
        if (/[a-f]/.test(id)) return id;
      }
    };
  }
  await agente.iniciar({ laços: false, ponte: false });
  const limpar = () => {
    agente.parar();
    tmp.limpar();
  };
  return { agente, cred, api, cli, relogio, log, guarda, c: tmp.c, limpar };
}

/** Conta estacionada pronta: pasta, credencial guardada e leitura de uso. */
export function contaEstacionada(m: Montado, letra: string, pct = 10, opcoes: { contaId?: string } = {}): string {
  const t = m.agente.trocador;
  const pasta = t.novaPasta();
  fs.writeFileSync(path.join(pasta, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: `${letra.toLowerCase()}@exemplo.com` } }));
  const b = blob(letra + "1", true, 3600, m.relogio.agora());
  const perfil: Perfil = {
    accountUuid: `acc-${letra}`,
    email: `${letra.toLowerCase()}@exemplo.com`,
    orgUuid: uuidDaOrg(letra),
    org: `Org ${letra}`,
    orgTipo: "x",
    tier: "default_max_5x",
  };
  const id = t.registrar(perfil, pasta, b);
  m.cred.d.set(pasta, b);
  Object.assign(m.agente.estado.contas[id]!, {
    janelas: [{ tipo: "five_hour", pct, resetEm: m.relogio.agora() + 3600 }],
    lidoEm: m.relogio.agora(),
    fonte: "api",
    contaId: opcoes.contaId ?? null,
  });
  return id;
}

/** A conta em uso: principal com o login dela, adotada pelo agente. */
export async function ativaEm(m: Montado, letra: string, pct: number, contaId?: string): Promise<string> {
  m.cred.d.set("principal", blob(letra + "1", true, 3600, m.relogio.agora()));
  const id = (await m.agente.trocador.conferirPrincipal())!;
  Object.assign(m.agente.estado.contas[id]!, {
    janelas: [{ tipo: "five_hour", pct, resetEm: m.relogio.agora() + 3600 }],
    lidoEm: m.relogio.agora(),
    fonte: "sessao",
    contaId: contaId ?? m.agente.estado.contas[id]!.contaId,
  });
  m.agente.estado.trocadaEm = 0;
  return id;
}

const base64url = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as Uint8Array).toString("base64url");

/** Como o painel cifra (painel/src/lib/codigo-do-login.ts), escrito de novo com o WebCrypto: a cifra é um contrato entre versões. */
export async function cifrarComoOPainel(chave: string, loginId: string, codigo: string): Promise<string> {
  const s = webcrypto.subtle;
  const ecdh = { name: "ECDH", namedCurve: "P-256" };
  const par = (await s.generateKey(ecdh, false, ["deriveBits"])) as webcrypto.CryptoKeyPair;
  const minha = new Uint8Array(await s.exportKey("raw", par.publicKey));
  const dele = Buffer.from(chave, "base64url");
  const segredo = await s.deriveBits({ name: "ECDH", public: await s.importKey("raw", dele, ecdh, false, []) }, par.privateKey, 256);
  const base = await s.importKey("raw", segredo, "HKDF", false, ["deriveKey"]);
  const info = new TextEncoder().encode(`${ROTULO}|${loginId}`);
  const k = await s.deriveKey({ name: "HKDF", hash: "SHA-256", salt: Buffer.concat([minha, dele]), info }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  return [ROTULO, base64url(minha), base64url(iv), base64url(await s.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(codigo)))].join(".");
}
