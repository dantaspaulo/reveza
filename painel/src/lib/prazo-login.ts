// Até quando vale o login de uma conta do Claude (0.34.0, nuvem 0078). O login inteiro acaba de 27 a 30 dias depois de a pessoa
// entrar, e só entrar de novo o estende; o provedor diz que ele pode parar até 3 dias antes. Não é o `loginExpiraEm`: aquele é o
// acesso das sessões, de algumas horas, que o computador renova sozinho. As mesmas contas da nuvem (rvz_vigiar_login_vence).

import type { Conta } from "@/dados/tipos"

const DIA = 86_400_000
/** Antes da data, o login já pode parar neste tanto. */
export const JANELA_LOGIN_MS = 3 * DIA
/** O painel chama a pessoa 7 dias antes de o login poder parar, como o primeiro aviso da nuvem. */
export const PERTO_LOGIN_MS = JANELA_LOGIN_MS + 7 * DIA
/** Entrar de novo põe a data semanas à frente: menos que isto é acerto da mesma data. */
const ACERTO_MS = 3_600_000

export type FaseLogin = "longe" | "perto" | "janela" | "passou"

export interface PrazoLogin {
  /** A data em que o login acaba. */
  ate: Date
  /** A partir daqui ele já pode parar. */
  desde: Date
  fase: FaseLogin
}

/** O prazo do login da conta; null quando não se sabe, ou quando não é ele que manda (sem login, de saída, do Antigravity). */
export function prazoDoLogin(conta: Pick<Conta, "loginAte" | "precisaLogin" | "saiEm" | "provedor">, agora: Date): PrazoLogin | null {
  if (conta.provedor === "agy" || conta.precisaLogin || conta.saiEm || !conta.loginAte) return null
  const ate = Date.parse(conta.loginAte)
  if (!Number.isFinite(ate)) return null
  const falta = ate - agora.getTime()
  const fase = falta <= 0 ? "passou" : falta <= JANELA_LOGIN_MS ? "janela" : falta <= PERTO_LOGIN_MS ? "perto" : "longe"
  return { ate: new Date(ate), desde: new Date(ate - JANELA_LOGIN_MS), fase }
}

/** A pessoa entrou de novo: a data andou. Sem a data de antes não dá para saber, porque ela pode só ter chegado agora. */
export function loginRenovado(antes: string | null | undefined, depois: string | null | undefined): boolean {
  const a = Date.parse(antes ?? "")
  const d = Date.parse(depois ?? "")
  return Number.isFinite(a) && Number.isFinite(d) && d > a + ACERTO_MS
}
