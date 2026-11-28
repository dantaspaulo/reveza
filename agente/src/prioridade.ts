// Prioridade por projeto (0.22.4). Pedido de 23/11/2026, item 9: "cliente em produção passa na frente de teste e
// rotina". Cada projeto da tela Projetos tem prioridade alta, normal (de fábrica) ou baixa; o subprojeto sem prioridade
// própria segue o de cima (a nuvem já manda a prioridade herdada). Com as contas curtas, as sessões de projeto baixa
// esperam primeiro, as normais seguem a regra das sessões críticas de hoje e as de alta nunca esperam por essa regra.
//
// A conta vale para o computador inteiro (ARQUITETURA 6, "Sessões críticas"): reservar conta não protege sessão. O jeito
// de guardar folga para quem importa é a sessão de menos importância esperar antes. A espera é a do mod (a mesma das
// críticas): o agente só diz, a cada sessão que pergunta com a pasta dela, se ela espera. Nenhum projeto diferente de
// normal neste computador: a resposta da ponte é a de antes, byte a byte.

import { ErroNuvem, type Nuvem, type RegraEmpresa, type RespostaPrioridades } from "./nuvem/tipos.js";
import { criarClassificadorComIncerto, EMPRESAS_LER_S, type AgentePasta, type Classificacao } from "./trilhas.js";
import type { Log } from "./util/log.js";
import type { Relogio } from "./util/tempo.js";

export type Prioridade = "alta" | "normal" | "baixa";

export const GATILHO_PRIORIDADE_PADRAO = 75;
export const GATILHO_PRIORIDADE_MIN = 30;
export const GATILHO_PRIORIDADE_MAX = 95;
/** As pastas já classificadas que ficam guardadas até a lista ou os agentes mudarem. */
const PASTAS_GUARDADAS_MAX = 1000;
/** Depois deste tempo (segundos), a leitura em voo não segura mais a próxima: duas leituras do minuto. */
const VOO_MAX_S = 2 * EMPRESAS_LER_S;

export function prioridadeValida(v: unknown): Prioridade | null {
  return v === "alta" || v === "normal" || v === "baixa" ? v : null;
}

/** O gatilho B (`prioridade_gatilho`): inteiro de 30 a 95. Gravado por fora como texto, fração ou fora da faixa: 75. */
export function gatilhoPrioridade(v: unknown): number {
  return typeof v === "number" && Number.isInteger(v) && v >= GATILHO_PRIORIDADE_MIN && v <= GATILHO_PRIORIDADE_MAX ? v : GATILHO_PRIORIDADE_PADRAO;
}

/** O que vai no campo `criticas` da resposta à sessão. `motivo` escolhe o texto da espera no mod. */
export interface EsperaDaSessao {
  segurar: boolean;
  gatilho: number;
  motivo: "prioridade" | "criticas";
}

export interface SituacaoDaSessao {
  /** As sessões críticas estão ligadas. */
  criticas: boolean;
  /** G, o gatilho das críticas. */
  gatilhoCriticas: number;
  /** B, o gatilho da prioridade baixa. */
  gatilhoPrioridade: number;
  /** Alguma conta em atividade está abaixo de x% (a `temFolga` das críticas); sem contas conhecidas, sim. */
  folgaAbaixo: (x: number) => boolean;
  /** A sessão foi marcada crítica: a marca vence o projeto. */
  marcada: boolean;
}

/**
 * Se a sessão espera, pela prioridade do projeto dela. null: nada a dizer (a resposta não leva o campo, como hoje com
 * as críticas desligadas).
 * - alta: nunca espera por esta regra.
 * - normal: a regra das críticas de hoje (espera sem folga abaixo de G, com elas ligadas).
 * - baixa: espera sem folga abaixo de B, ou quando a normal esperaria (com B maior que G, a baixa nunca segue enquanto a
 *   normal espera).
 */
export function esperaPorPrioridade(prioridade: Prioridade, s: SituacaoDaSessao): EsperaDaSessao | null {
  const comum: EsperaDaSessao | null = s.criticas ? { segurar: !s.folgaAbaixo(s.gatilhoCriticas), gatilho: s.gatilhoCriticas, motivo: "criticas" } : null;
  if (prioridade === "baixa") {
    if (!s.folgaAbaixo(s.gatilhoPrioridade)) return { segurar: !s.marcada, gatilho: s.gatilhoPrioridade, motivo: "prioridade" };
    if (comum?.segurar) return { ...comum, segurar: !s.marcada };
    return comum;
  }
  if (!comum) return null;
  return prioridade === "alta" || s.marcada ? { ...comum, segurar: false } : comum;
}

export interface ListaPrioridades {
  projetos: { id: string; nome: string; prioridade: Prioridade }[];
  regras: RegraEmpresa[];
}

/**
 * A prioridade de uma pasta (no formato da nuvem): a regra que vence é a mais específica entre as de TODOS os projetos
 * da lista (a de um projeto normal mais funda vence a de um baixa mais larga). Os projetos diferentes de normal entram
 * no classificador como estritos só para ele dizer `incerto` quando a pasta do OpenBot do agente não se sabe e poderia
 * mudar o resultado: aí vale normal (falha aberta, sem a espera de 180 s das trilhas).
 */
export function classificadorDePrioridade(lista: ListaPrioridades, agentes: AgentePasta[]): (pasta: string) => Prioridade {
  const porId = new Map(lista.projetos.map((p) => [p.id, p.prioridade] as const));
  const empresas = lista.projetos.map((p) => (p.prioridade === "normal" ? { id: p.id, nome: p.nome } : { id: p.id, nome: p.nome, estrita: true }));
  const classificar: (pasta: string) => Classificacao = criarClassificadorComIncerto(empresas, lista.regras, agentes);
  return (pasta) => {
    const r = classificar(pasta);
    if (r.incerto || !r.empresa) return "normal";
    return porId.get(r.empresa) ?? "normal";
  };
}

export interface DepsPrioridades {
  nuvem: () => Nuvem | null;
  relogio: Relogio;
  log: Log;
  /** Os agentes do OpenBot com a pasta como a nuvem guarda (a mesma lista enquanto a leitura não muda). */
  agentes: () => AgentePasta[];
  /** A pasta da sessão como a nuvem guarda. */
  pastaDe: (cwd: string) => string;
}

/**
 * A lista da nuvem (`agente_prioridades`), lida a cada minuto, só em memória. Função ausente (nuvem antes da 0052): lista
 * vazia, um registro. Outro erro: vale a última lista boa. Depois de religar sem nuvem, não há lista: ninguém espera
 * por prioridade.
 */
export class Prioridades {
  private lista: ListaPrioridades = { projetos: [], regras: [] };
  private lidaEm: number | null = null;
  private emVoo: Promise<void> | null = null;
  /** Quando a leitura em voo começou e o número dela (só a mais nova troca a lista). */
  private vooEm = 0;
  private voo = 0;
  private avisouSemFuncao = false;
  private avisouFalha = false;
  private classificar: ((pasta: string) => Prioridade) | null = null;
  private agentesVistos: AgentePasta[] | null = null;
  private guardadas = new Map<string, Prioridade>();

  constructor(private d: DepsPrioridades) {}

  /** Nenhum projeto diferente de normal neste computador (a nuvem manda a lista vazia nesse caso). */
  vazia(): boolean {
    return !this.lista.projetos.some((p) => p.prioridade !== "normal");
  }

  temBaixa(): boolean {
    return this.lista.projetos.some((p) => p.prioridade === "baixa");
  }

  /**
   * Lê a lista se a última leitura passou de um minuto (ou já, com `forcar`). Nunca lança. Com uma leitura em voo há
   * menos de dois minutos, não começa outra nem espera por ela (quem chama segue na hora). Passado esse teto, a presa é
   * abandonada (a chamada à nuvem não tem prazo próprio): começa outra, e a resposta atrasada da velha não vale mais.
   */
  async ler(forcar = false): Promise<void> {
    const nuvem = this.d.nuvem();
    if (!nuvem?.prioridades) return;
    const t = this.d.relogio.agora();
    if (this.emVoo && t - this.vooEm < VOO_MAX_S) return;
    if (!forcar && this.lidaEm !== null && t - this.lidaEm < EMPRESAS_LER_S) return;
    this.lidaEm = t;
    this.vooEm = t;
    const n = ++this.voo;
    const leitura = (async () => {
      try {
        const r = await nuvem.prioridades!();
        if (n !== this.voo) return;
        this.trocar(r);
        this.avisouFalha = false;
      } catch (e) {
        if (n !== this.voo) return;
        if (e instanceof ErroNuvem && (e.codigo === "PGRST202" || e.codigo === "42883")) {
          this.trocar({ projetos: [], regras: [] });
          if (!this.avisouSemFuncao) this.d.log.info("prioridade por projeto: a nuvem ainda não tem a função (atualize a nuvem); ninguém espera por prioridade");
          this.avisouSemFuncao = true;
        } else if (!this.avisouFalha) {
          this.avisouFalha = true;
          this.d.log.erro(`prioridade por projeto: não li a lista da nuvem (${(e as Error).message}); vale a última lida`);
        }
      } finally {
        if (n === this.voo) this.emVoo = null;
      }
    })();
    this.emVoo = leitura;
    return leitura;
  }

  private trocar(r: RespostaPrioridades): void {
    const nova: ListaPrioridades = {
      projetos: r.projetos.flatMap((p) => {
        const prioridade = prioridadeValida(p.prioridade);
        return prioridade ? [{ id: p.id, nome: p.nome, prioridade }] : [];
      }),
      regras: r.regras,
    };
    if (JSON.stringify(nova) === JSON.stringify(this.lista)) return;
    this.lista = nova;
    this.classificar = null;
  }

  /** A prioridade da sessão que roda em `cwd`. Lista vazia ou pasta que não se lê: normal. */
  de(cwd: string): Prioridade {
    if (this.vazia()) return "normal";
    const agentes = this.d.agentes();
    if (!this.classificar || agentes !== this.agentesVistos) {
      this.agentesVistos = agentes;
      this.classificar = classificadorDePrioridade(this.lista, agentes);
      this.guardadas.clear();
    }
    let pasta: string;
    try {
      pasta = this.d.pastaDe(cwd);
    } catch {
      return "normal";
    }
    const guardada = this.guardadas.get(pasta);
    if (guardada) return guardada;
    const p = this.classificar(pasta);
    if (this.guardadas.size >= PASTAS_GUARDADAS_MAX) this.guardadas.clear();
    this.guardadas.set(pasta, p);
    return p;
  }
}
