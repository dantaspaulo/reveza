// O prazo dos pedidos à internet (0.33.1): volta na hora certa mesmo com um pedido que não obedece ao corte. O de um
// trabalho inteiro (`noPrazo`) é provado em saida-presa.test.ts.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { AgyCli } from "../src/agycli.js";
import { ApiAnthropic } from "../src/anthropic.js";
import { GithubOficial } from "../src/atualizar.js";
import { ClaudeCli } from "../src/claudecli.js";
import { comPrazo } from "../src/util/prazo.js";
import { ExecutorFalso } from "./falsos.js";

const nunca = () => new Promise<never>(() => undefined);
/** O que o teste espera no máximo: sem o prazo, o pedido não volta nunca, e o teste diz isso em vez de parar. */
const antes = <T>(ms: number, p: Promise<T>) =>
  Promise.race([p, new Promise<"não voltou">((r) => setTimeout(() => r("não voltou"), ms).unref())]);

describe("comPrazo", () => {
  test("quem não obedece ao corte não segura: volta com erro, e o corte foi pedido", async () => {
    let corte: AbortSignal | undefined;
    const r = await antes(3000, comPrazo(50, (c) => ((corte = c), nunca())).catch((e: Error) => e.message));
    assert.match(String(r), /^timeout: sem resposta/);
    assert.equal(corte!.aborted, true);
  });

  test("o que termina antes devolve o resultado ou o erro dele, sem corte depois", async () => {
    let corte: AbortSignal | undefined;
    assert.equal(await comPrazo(60, async (c) => ((corte = c), "veio")), "veio");
    await assert.rejects(comPrazo(60, async () => Promise.reject(new Error("caiu"))), /caiu/);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(corte!.aborted, false);
  });
});

describe("os pedidos do agente", () => {
  test("a leitura de uso e o perfil voltam sem resposta, no pedido ou no corpo", async () => {
    const semResposta = nunca as unknown as typeof fetch;
    const semCorpo = (async () => ({ status: 200, ok: true, json: nunca })) as unknown as typeof fetch;
    for (const f of [semResposta, semCorpo]) {
      const api = new ApiAnthropic("0.0.0", "https://exemplo.invalid", f, 50);
      assert.deepEqual(await antes(3000, api.uso("x")), { status: 0 });
      assert.deepEqual(await antes(3000, api.perfil("x")), { status: 0 });
    }
  });

  test("a lista de versões e o pacote levam o corte junto", async () => {
    const cortes: unknown[] = [];
    const f = (async (_url: string, op: RequestInit) => {
      cortes.push(op.signal);
      return new Response("[]", { status: 500 });
    }) as unknown as typeof fetch;
    const github = new GithubOficial("0.0.0", f);
    await assert.rejects(github.publicadas(), /respondeu 500/);
    await assert.rejects(github.baixar("0.0.1", "nao-grava"), /respondeu 500/);
    assert.equal(cortes.length, 2);
    assert.ok(cortes.every((c) => c instanceof AbortSignal));
  });
});

test("a renovação que passa do prazo leva a árvore: nenhum programa fica para trás com o login", async () => {
  const exec = new ExecutorFalso();
  for (const cli of [new ClaudeCli(exec as never, "/falso/assistente", "macos"), new AgyCli(exec, "/falso/agy")]) {
    for (const tentativa of [0, 1] as const) await cli.renovar("/conta/x", tentativa);
  }
  assert.deepEqual(exec.chamadas.map((c) => c.arvore), [true, true, true, true]);
});
