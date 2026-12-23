// O que o assistente disse quando o login não renovou, num tipo de uma lista fechada. A saída dele nunca vai para o
// registro: ela pode trazer um token. Sem o motivo, a causa de um login que cai sozinho ficava só em hipótese (12 quedas
// em quatro semanas num computador, levantadas em 14/12/2026).

import type { Resultado } from "./util/executor.js";

const TIPOS: [RegExp, string][] = [
  [/another Claude Code process/i, "outro processo renovando"],
  [/can't save to|config directory.*is full|disk quota/i, "não gravou o login"],
  [/session expired and could not be refreshed/i, "a sessão venceu e não renova"],
  [/invalid_grant/i, "token de renovação recusado"],
  [/revoked/i, "login revogado"],
  [/\/login\b|not logged in|"loggedIn"\s*:\s*false/i, "sem login"],
  [/invalid authentication|authentication_error|\b401\b/i, "autenticação recusada"],
  [/hit your [\w ]{0,30}limit|usage limit reached/i, "limite de uso"],
  [/overloaded|\b(?:429|5\d\d)\b/i, "serviço ocupado ou fora"],
  [/fetch failed|network|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|timed? ?out|connection error/i, "rede"],
];

/** O tipo da recusa: só textos desta lista, nunca um trecho da saída. */
export function tipoDaRecusa(r: Resultado | void): string {
  if (!r) return "sem resposta";
  const saida = `${r.saida}\n${r.erro}`;
  for (const [re, tipo] of TIPOS) if (re.test(saida)) return tipo;
  return r.codigo === 0 ? "respondeu sem renovar" : `sem motivo conhecido (código ${Number(r.codigo)})`;
}

/**
 * O assistente usou o login e o provedor o aceitou: a chamada curta (`-p`) respondeu, ou bateu o limite de uso da conta
 * (só uma conta com login válido tem limite). O login funciona, mesmo sem ter sido renovado agora.
 */
export function loginRespondeu(r: Resultado | void): boolean {
  if (!r || !/"type"\s*:\s*"result"/.test(r.saida)) return false;
  if (r.codigo === 0 && /"is_error"\s*:\s*false/.test(r.saida)) return true;
  return /hit your [\w ]{0,30}limit|usage limit reached/i.test(r.saida);
}
