// Depois de atualizar: o agente novo subiu de verdade? (0.24.0, item 11)
//
// Antes, bastava o agente novo responder na ponte local com a versão nova em 30 s. Um agente que responde mas não
// consegue falar com a nuvem (a conta não troca, o painel não vê o computador) passava como bom. Agora, quando o agente
// de antes falava com a nuvem, o novo também precisa falar em até 2 min; senão o instalador volta para a anterior.
// Quem estava sem rede já antes não volta por isso. O agente que a nuvem mandou esperar (`nuvem.semEntrar`
// "barrado", 0.34.6) também não: a versão de antes entraria na mesma fila. O recusado volta: pode ser defeito do login da nova.

/**
 * O agente que estava rodando falava com a nuvem? Lê o `reveza status --json` de antes de atualizar. Agente antigo sem
 * o campo `nuvem.online`, parado ou sem nuvem: não (e a espera depois não cobra a nuvem).
 */
export function falavaComNuvem(est) {
  return !!est && est.parado !== true && est.nuvem?.ligada === true && est.nuvem?.online === true;
}

/**
 * Espera o agente novo. `ler()` devolve o `status --json` de agora (ou null sem resposta); `dormir(ms)` e `agora()`
 * vêm de fora para o teste. Os prazos são de relógio (cada leitura do status leva tempo): `resposta` segundos para o
 * agente novo responder com a `versao`, e, se `nuvemAntes`, mais `nuvem` segundos para ele falar com a nuvem.
 * Devolve `{ ok: true }`, `{ ok: true, barrado: true }` ou `{ ok: false, motivo: "nao_respondeu" | "sem_nuvem" }`.
 */
export async function esperarAgenteNovo({ ler, versao, nuvemAntes, dormir, agora = Date.now, resposta = 30, nuvem = 120 }) {
  const doNovo = (e) => !!e && e.parado !== true && e.programa === versao;
  const ate = agora() + resposta * 1000;
  let e = ler();
  while (!doNovo(e)) {
    if (agora() >= ate) return { ok: false, motivo: "nao_respondeu" };
    await dormir(1000);
    e = ler();
  }
  if (!nuvemAntes) return { ok: true };
  const ateNuvem = agora() + nuvem * 1000;
  // só vale a resposta do agente novo: no meio da troca, a porta pode responder ainda pelo antigo
  while (!(doNovo(e) && e.nuvem?.ligada === true && e.nuvem?.online === true)) {
    if (doNovo(e) && e.nuvem?.ligada === true && e.nuvem?.semEntrar === "barrado") return { ok: true, barrado: true };
    if (agora() >= ateNuvem) return { ok: false, motivo: "sem_nuvem" };
    await dormir(1000);
    e = ler();
  }
  return { ok: true };
}
