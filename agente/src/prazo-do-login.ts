// A data em que o login de cada conta do Claude acaba (0.34.0, nuvem 0078). O acesso das sessões vence em horas e o agente o renova;
// o login inteiro acaba de 27 a 30 dias depois de a pessoa entrar, e só entrar de novo o estende. A data está no login guardado
// (`refreshTokenExpiresAt`). Daqui sobe só ela, com a versão do cofre de onde veio: o painel a mostra, e a nuvem avisa antes. A cópia
// velha de uma conta que entrou de novo noutro computador tem outra versão, e a nuvem não a aceita. Por isso ela vai de novo a cada
// versão, mesmo igual: sem isso a nuvem não sabe se o login que mudou ainda é aquele.

import { oauth, type Blob } from "./credenciais/blob.js";
import type { ContaLocal } from "./estado.js";
import { ErroNuvem, type Nuvem } from "./nuvem/tipos.js";
import type { Log } from "./util/log.js";
import type { Relogio } from "./util/tempo.js";

/** Nuvem sem a função (antes da 0078): só tenta de novo depois disto. */
export const PRAZO_SEM_FUNCAO_S = 3600;
/** O envio que falhou por outro motivo, ou a leitura que não respondeu, espera isto. */
export const PRAZO_RECUO_S = 300;

/** A nuvem aceita até tantas contas por pedido. */
export const PRAZO_LOTE = 200;
/** Duas datas a menos disto uma da outra são do mesmo login. */
export const FOLGA_FIM_MS = 3_600_000;

/** A data do fim do login, em milissegundos. O que não é uma data dos nossos tempos (vazio, zero, texto, segundos) é "não se sabe". */
export function fimDoLogin(blob: Blob | null | undefined): number | null {
  const v = oauth(blob).refreshTokenExpiresAt;
  return typeof v === "number" && Number.isFinite(v) && v > 1e12 && v < 1e13 ? v : null;
}

export interface DepsPrazo {
  nuvem: () => Nuvem | null;
  contas: () => Record<string, ContaLocal>;
  /** O login da conta que vale neste computador, o que sobe ao cofre. Lança se não respondeu, ou se o que está em uso não é dela. */
  login: (c: ContaLocal) => Promise<Blob | null>;
  relogio: Relogio;
  log: Log;
}

export class PrazoDoLogin {
  /** De cada conta, a versão do cofre já contada à nuvem (ou sem data): cada leitura do chaveiro abre um processo. */
  private feitas = new Map<string, number>();
  private esperarAte = 0;
  private emPasso = false;
  private avisouSemFuncao = false;
  private avisouFalha = false;

  constructor(private d: DepsPrazo) {}

  /** Manda as datas que a nuvem ainda não tem, juntas. Nunca lança; sem nada novo, não lê nem chama nada. */
  async passo(): Promise<void> {
    const nuvem = this.d.nuvem();
    if (!nuvem?.loginAte || this.emPasso || this.d.relogio.agora() < this.esperarAte) return;
    this.emPasso = true;
    try {
      const novas: { id: string; conta_id: string; versao: number; ate: number }[] = [];
      let muda = false;
      for (const c of Object.values(this.d.contas())) {
        const versao = c.versaoCofre;
        // o login próprio (0.28.0) é outro login, só deste computador: a data dele não é a da conta
        if ((c.provedor ?? "claude") !== "claude" || c.proprio || c.precisaLogin || !c.contaId || !versao) continue;
        if (this.feitas.get(c.id) === versao) continue;
        const lido = await this.d.login(c).catch(() => undefined);
        if (lido === undefined) muda = true;
        // sem resposta, ou com a versão mudando no meio da leitura: fica para depois
        if (lido === undefined || c.versaoCofre !== versao) continue;
        const ate = fimDoLogin(lido);
        if (ate === null) this.feitas.set(c.id, versao);
        else novas.push({ id: c.id, conta_id: c.contaId, versao, ate });
      }
      // o chaveiro que não respondeu (computador bloqueado) não é perguntado a cada busca
      if (muda) this.esperarAte = this.d.relogio.agora() + PRAZO_RECUO_S;
      if (!novas.length) return;
      for (let i = 0; i < novas.length; i += PRAZO_LOTE) {
        const lote = novas.slice(i, i + PRAZO_LOTE);
        const r = await nuvem.loginAte(lote.map((n) => ({ conta_id: n.conta_id, versao: String(n.versao), ate: new Date(n.ate).toISOString() })));
        if (!r.ok) throw new Error("a nuvem não aceitou");
        // a recusada (a cópia daqui já não é a do cofre) também está feita: a versão certa, quando chegar, vai
        for (const n of lote) this.feitas.set(n.id, n.versao);
      }
      this.avisouFalha = false;
      this.avisouSemFuncao = false;
    } catch (e) {
      const semFuncao = e instanceof ErroNuvem && (e.codigo === "PGRST202" || e.codigo === "42883");
      this.esperarAte = this.d.relogio.agora() + (semFuncao ? PRAZO_SEM_FUNCAO_S : PRAZO_RECUO_S);
      if (semFuncao) {
        if (!this.avisouSemFuncao) this.d.log.info("prazo dos logins: a nuvem ainda não tem a função (atualize a nuvem)");
        this.avisouSemFuncao = true;
      } else if (!this.avisouFalha) {
        this.avisouFalha = true;
        this.d.log.erro(`prazo dos logins: não mandei as datas à nuvem (${(e as Error).message}); tento de novo`);
      }
    } finally {
      this.emPasso = false;
    }
  }
}
