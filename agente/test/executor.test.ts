// O executor de verdade: no prazo, `arvore` mata também o que o programa abriu (o instalador abre o build do painel e a
// publicação; sem isso o neto seguia publicando sozinho e segurava a saída aberta até terminar).

import { test } from "node:test";
import assert from "node:assert/strict";
import { descendentes, executorReal } from "../src/util/executor.js";

test("descendentes: filhos e netos pela tabela do ps, sem o próprio processo nem os de fora", () => {
  const tabela = ["    1     0", "  100     1", "  200   100", "  201   100", "  300   200", "  400     1", "  500   500", ""].join("\n");
  assert.deepEqual(descendentes(tabela, 100), [200, 201, 300]);
  assert.deepEqual(descendentes(tabela, 300), []);
  assert.deepEqual(descendentes("", 100), []);
});

const vivo = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("no prazo, com arvore, o neto morre junto e o rodar volta logo", async () => {
  const neto = `setTimeout(() => {}, 60000)`;
  const filho = `const { spawn } = require("node:child_process");
const n = spawn(process.execPath, ["-e", ${JSON.stringify(neto)}], { stdio: "inherit" });
process.stdout.write(String(n.pid) + "\\n");
setTimeout(() => {}, 60000);`;
  const inicio = Date.now();
  const r = await executorReal.rodar([process.execPath, "-e", filho], { timeoutMs: 1500, arvore: true });
  assert.ok(Date.now() - inicio < 20_000, `voltou em ${Date.now() - inicio} ms`);
  const pid = Number(r.saida.trim().split(/\s+/)[0]);
  assert.ok(pid > 0, r.saida);
  for (let i = 0; i < 50 && vivo(pid); i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.equal(vivo(pid), false, "o neto morreu");
});

/**
 * Um programa que abre outro e deixa com ele a saída aberta. `fica`: ele mesmo não termina. Solto (`detached`) porque no
 * Windows o Node leva junto os filhos que não são.
 */
const comNeto = (fica: boolean) => `const { spawn } = require("node:child_process");
const n = spawn(process.execPath, ["-e", "setTimeout(() => {}, 40000)"], { stdio: "inherit", detached: true });
process.stdout.write(String(n.pid) + "\\n");
n.unref();
${fica ? "setTimeout(() => {}, 40000);" : "setTimeout(() => process.exit(3), 300);"}`;

test("no prazo, o neto que segura a saída não segura o rodar: volta com o que leu e com o código do programa (0.33.1)", async () => {
  const netos: number[] = [];
  const mortos: number[] = [];
  const matar = process.kill;
  process.kill = ((p: number, s?: string | number) => (s && mortos.push(p), matar.call(process, p, s))) as typeof process.kill;
  const uma = async (fica: boolean, arvore = false) => {
    const inicio = Date.now();
    const r = await executorReal.rodar([process.execPath, "-e", comNeto(fica)], { timeoutMs: 2500, arvore });
    const ms = Date.now() - inicio;
    const pid = Number(r.saida.trim().split(/\s+/)[0]);
    assert.ok(pid > 0, `leu a saída: ${JSON.stringify(r)}`);
    netos.push(pid);
    const seguia = vivo(pid);
    if (seguia) process.kill(pid, "SIGKILL");
    return { ms, codigo: r.codigo, seguia };
  };
  const [morto, certo, certoComArvore] = await Promise.all([uma(true), uma(false), uma(false, true)]).finally(() => (process.kill = matar));
  assert.ok(morto.ms < 15_000 && certo.ms < 15_000, `voltaram em ${morto.ms} e ${certo.ms} ms`);
  assert.deepEqual([morto.seguia, certo.seguia], [true, true], "o neto não é do agente: segue vivo");
  assert.equal(morto.codigo, 1, "morto no prazo");
  assert.deepEqual([certo.codigo, certoComArvore.codigo], [3, 3], "terminou sozinho antes");
  assert.deepEqual(mortos.filter((p) => !netos.includes(p)), [], "quem já saiu não é morto pelo número: ele pode ser de outro programa");
});
