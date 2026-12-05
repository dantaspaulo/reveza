// A leitura de uso que a nuvem tem de cada conta (0.25.1). Quem lê o uso de uma conta é o computador que tem a posse
// dela; os outros guardavam a última leitura que eles mesmos fizeram, que envelhece enquanto a conta está fora, e o
// status a mostrava "sem leitura" (quem soma a folga das contas pelo status a contava como inútil). Aqui o agente traz o
// número que a nuvem já tem (agente_uso_contas, 0061), só em memória. Só para MOSTRAR (status, ponte, barra): o estado
// gravado, a decisão de troca, o histórico e o relato à nuvem seguem com a leitura local.

import { ErroNuvem, type Nuvem, type UsoContaNuvem } from "./nuvem/tipos.js";
import type { Log } from "./util/log.js";
import type { Relogio } from "./util/tempo.js";

/** No máximo uma leitura a cada tanto (segundos): o número da nuvem muda a cada minuto, e isto é só para mostrar. */
export const USO_NUVEM_LER_S = 120;
/** A leitura em voo há mais que isto (a chamada à nuvem não tem prazo próprio) é abandonada: a seguinte não espera. */
export const USO_NUVEM_VOO_MAX_S = 2 * USO_NUVEM_LER_S;
/** A leitura guardada vale por isto depois de lida; passou, não se mostra (volta a local). */
export const USO_NUVEM_VALIDA_S = 15 * 60;
/** Nuvem sem a função (antes da 0061): só tenta de novo depois disto. */
export const USO_NUVEM_SEM_FUNCAO_S = 3600;

export interface DepsUsoDaNuvem {
  nuvem: () => Nuvem | null;
  relogio: Relogio;
  log: Log;
}

export type LeituraDaNuvem = Pick<UsoContaNuvem, "janelas" | "com"> & { lidoEm: number };

export class UsoDaNuvem {
  private porConta = new Map<string, LeituraDaNuvem>();
  /** Quando a última leitura boa chegou (o prazo do que está guardado). */
  private boaEm: number | null = null;
  private tentadaEm: number | null = null;
  private semFuncaoAte = 0;
  private emVoo: Promise<void> | null = null;
  private vooEm = 0;
  private voo = 0;
  private avisouSemFuncao = false;
  private avisouFalha = false;

  constructor(private d: DepsUsoDaNuvem) {}

  /**
   * Lê se a última tentativa passou de USO_NUVEM_LER_S (ou já, com `forcar`). Nunca lança. Com uma leitura em voo há
   * menos de USO_NUVEM_VOO_MAX_S, não começa outra nem espera por ela; passado esse teto, a presa é abandonada e a
   * resposta atrasada dela não vale mais.
   */
  async ler(forcar = false): Promise<void> {
    const nuvem = this.d.nuvem();
    if (!nuvem?.usoDasContas) return;
    const t = this.d.relogio.agora();
    if (this.emVoo && t - this.vooEm < USO_NUVEM_VOO_MAX_S) return;
    if (t < this.semFuncaoAte) return;
    if (!forcar && this.tentadaEm !== null && t - this.tentadaEm < USO_NUVEM_LER_S) return;
    this.tentadaEm = t;
    this.vooEm = t;
    const n = ++this.voo;
    const leitura = (async () => {
      try {
        const r = await nuvem.usoDasContas!();
        if (n !== this.voo) return;
        this.trocar(r);
        this.avisouFalha = false;
        this.avisouSemFuncao = false;
      } catch (e) {
        if (n !== this.voo) return;
        if (e instanceof ErroNuvem && (e.codigo === "PGRST202" || e.codigo === "42883")) {
          this.porConta = new Map();
          this.boaEm = null;
          this.semFuncaoAte = this.d.relogio.agora() + USO_NUVEM_SEM_FUNCAO_S;
          if (!this.avisouSemFuncao) this.d.log.info("uso das contas: a nuvem ainda não tem a função (atualize a nuvem); o status mostra só a leitura deste computador");
          this.avisouSemFuncao = true;
        } else if (!this.avisouFalha) {
          this.avisouFalha = true;
          this.d.log.erro(`uso das contas: não li a leitura da nuvem (${(e as Error).message}); vale a última lida`);
        }
      } finally {
        if (n === this.voo) this.emVoo = null;
      }
    })();
    this.emVoo = leitura;
    return leitura;
  }

  private trocar(r: UsoContaNuvem[]): void {
    const novo = new Map<string, LeituraDaNuvem>();
    for (const c of r) {
      if (!c.janelas.length) continue;
      novo.set(c.conta_id, { janelas: c.janelas, com: c.com, lidoEm: Math.max(...c.janelas.map((j) => j.lidoEm)) });
    }
    this.porConta = novo;
    this.boaEm = this.d.relogio.agora();
  }

  /** A leitura da nuvem de uma conta (pelo id na nuvem), se a última boa ainda está no prazo. */
  de(contaId: string | null): LeituraDaNuvem | null {
    if (!contaId || this.boaEm === null || this.d.relogio.agora() - this.boaEm > USO_NUVEM_VALIDA_S) return null;
    return this.porConta.get(contaId) ?? null;
  }
}
