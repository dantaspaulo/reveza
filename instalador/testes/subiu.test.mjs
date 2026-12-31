// Depois de atualizar (0.24.0, item 11): o agente novo precisa responder na ponte local e, se o de antes falava com a
// nuvem, falar com ela também. Senão o instalador volta para a versão anterior. Relógio e leituras falsos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { esperarAgenteNovo, falavaComNuvem } from "../lib/subiu.mjs";

/** Um relógio falso: dormir avança o tempo, e cada leitura do status custa `custo` ms (o `reveza status` demora). */
function cenario(leituras, { custo = 0 } = {}) {
  let agora = 0;
  let n = 0;
  return {
    ler: () => {
      agora += custo;
      const e = typeof leituras === "function" ? leituras(agora) : leituras[Math.min(n, leituras.length - 1)];
      n++;
      return e;
    },
    dormir: async (ms) => { agora += ms; },
    agora: () => agora,
    lidas: () => n,
    tempo: () => agora,
  };
}
const est = (programa, online, ligada = true) => ({ parado: false, programa, nuvem: { ligada, online, computadorId: "pc" } });

test("o de antes falava com a nuvem: só com nuvem ligada, online e agente de pé", () => {
  assert.equal(falavaComNuvem(est("0.23.1", true)), true);
  assert.equal(falavaComNuvem(est("0.23.1", false)), false, "sem rede já antes: não volta por isso (I2)");
  assert.equal(falavaComNuvem(est("0.23.1", null)), false, "ainda não tinha falado");
  assert.equal(falavaComNuvem(est("0.23.1", true, false)), false, "nuvem desligada");
  assert.equal(falavaComNuvem({ parado: true }), false);
  assert.equal(falavaComNuvem({ parado: false, programa: "0.1.0" }), false, "agente antigo sem o campo");
  assert.equal(falavaComNuvem(null), false);
  assert.equal(falavaComNuvem(undefined), false);
});

test("I3: o agente novo responde e fala com a nuvem: segue", async () => {
  const c = cenario([null, est("0.23.1", true), est("0.24.0", null), est("0.24.0", null), est("0.24.0", true)]);
  const r = await esperarAgenteNovo({ ler: c.ler, versao: "0.24.0", nuvemAntes: true, dormir: c.dormir, agora: c.agora });
  assert.deepEqual(r, { ok: true });
  assert.ok(c.tempo() < 10_000);
});

test("I1: o agente novo responde, mas não fala com a nuvem em 2 min, e o de antes falava: volta", async () => {
  const c = cenario([est("0.24.0", null)]);
  const r = await esperarAgenteNovo({ ler: c.ler, versao: "0.24.0", nuvemAntes: true, dormir: c.dormir, agora: c.agora });
  assert.deepEqual(r, { ok: false, motivo: "sem_nuvem" });
  assert.ok(c.tempo() >= 120_000 && c.tempo() <= 125_000, `esperou ${c.tempo()} ms`);
  // a rede caiu no agente novo (online falso) até o fim: também volta
  const d = cenario([est("0.24.0", false)]);
  assert.deepEqual(await esperarAgenteNovo({ ler: d.ler, versao: "0.24.0", nuvemAntes: true, dormir: d.dormir, agora: d.agora }), { ok: false, motivo: "sem_nuvem" });
  // perdeu a ligação com a nuvem (a configuração não veio): volta
  const e = cenario([est("0.24.0", null, false)]);
  assert.deepEqual(await esperarAgenteNovo({ ler: e.ler, versao: "0.24.0", nuvemAntes: true, dormir: e.dormir, agora: e.agora }), { ok: false, motivo: "sem_nuvem" });
});

test("I2: o de antes não falava com a nuvem: basta responder", async () => {
  const c = cenario([est("0.24.0", null)]);
  assert.deepEqual(await esperarAgenteNovo({ ler: c.ler, versao: "0.24.0", nuvemAntes: false, dormir: c.dormir, agora: c.agora }), { ok: true });
  assert.equal(c.lidas(), 1);
});

test("o agente novo não responde em 30 s: volta, sem esperar a nuvem", async () => {
  const c = cenario([null, est("0.23.1", true), { parado: true }]);
  const r = await esperarAgenteNovo({ ler: c.ler, versao: "0.24.0", nuvemAntes: true, dormir: c.dormir, agora: c.agora });
  assert.deepEqual(r, { ok: false, motivo: "nao_respondeu" });
  assert.ok(c.tempo() >= 30_000 && c.tempo() <= 32_000, `esperou ${c.tempo()} ms`);
});

test("os prazos são de relógio: uma leitura lenta não estica a espera (cada status leva 2 s)", async () => {
  const c = cenario([est("0.24.0", null)], { custo: 2000 });
  const r = await esperarAgenteNovo({ ler: c.ler, versao: "0.24.0", nuvemAntes: true, dormir: c.dormir, agora: c.agora });
  assert.deepEqual(r, { ok: false, motivo: "sem_nuvem" });
  assert.ok(c.tempo() <= 126_000, `esperou ${c.tempo()} ms`);
  const d = cenario([null], { custo: 2000 });
  assert.deepEqual(await esperarAgenteNovo({ ler: d.ler, versao: "0.24.0", nuvemAntes: true, dormir: d.dormir, agora: d.agora }), { ok: false, motivo: "nao_respondeu" });
  assert.ok(d.tempo() <= 33_000, `esperou ${d.tempo()} ms`);
});

test("o agente volta a não responder no meio da espera pela nuvem: segue esperando até falar, ou volta", async () => {
  // o serviço reiniciou no meio (uma leitura sem resposta) e depois fala com a nuvem
  const c = cenario([est("0.24.0", null), null, est("0.24.0", true)]);
  assert.deepEqual(await esperarAgenteNovo({ ler: c.ler, versao: "0.24.0", nuvemAntes: true, dormir: c.dormir, agora: c.agora }), { ok: true });
  // quem respondeu online foi a versão antiga (a porta ainda era dela): não conta
  const d = cenario([est("0.24.0", null), est("0.23.1", true)]);
  assert.deepEqual(await esperarAgenteNovo({ ler: d.ler, versao: "0.24.0", nuvemAntes: true, dormir: d.dormir, agora: d.agora }), { ok: false, motivo: "sem_nuvem" });
});

test("a nuvem mandou o agente novo esperar para entrar: segue, sem voltar de versão; recusado, volta", async () => {
  const barrado = { ...est("0.34.6", false), nuvem: { ligada: true, online: false, semEntrar: "barrado", computadorId: "pc" } };
  const c = cenario([est("0.34.6", null), barrado]);
  assert.deepEqual(await esperarAgenteNovo({ ler: c.ler, versao: "0.34.6", nuvemAntes: true, dormir: c.dormir, agora: c.agora }), { ok: true, barrado: true });
  const r = cenario([{ ...barrado, nuvem: { ...barrado.nuvem, semEntrar: "recusado" } }]);
  assert.deepEqual(await esperarAgenteNovo({ ler: r.ler, versao: "0.34.6", nuvemAntes: true, dormir: r.dormir, agora: r.agora }), { ok: false, motivo: "sem_nuvem" });
  // o de antes barrado não vale pelo novo
  const d = cenario([est("0.34.6", null), { ...barrado, programa: "0.34.5" }]);
  assert.deepEqual(await esperarAgenteNovo({ ler: d.ler, versao: "0.34.6", nuvemAntes: true, dormir: d.dormir, agora: d.agora }), { ok: false, motivo: "sem_nuvem" });
});
