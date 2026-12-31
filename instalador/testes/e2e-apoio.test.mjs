// O apoio do teste de ponta a ponta. A senha sorteada saía curta 1 vez em 133, o agente a recusava (mínimo de 32) e a conferência
// ficava vermelha sem defeito nenhum; e o registro só mostrava o fim do rastro, sem o motivo (17/11, 24/11 e 30/12/2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { RAIZ, senhaDeComputador, trechoDoErro } from "./apoio-instalador.mjs";

test("a senha do computador de teste tem sempre o tamanho da de verdade", () => {
  const senhas = Array.from({ length: 5000 }, senhaDeComputador);
  assert.deepEqual([...new Set(senhas.map((s) => s.length))], [48]);
  assert.equal(new Set(senhas).size, senhas.length, "sorteada a cada vez");
  // o e2e não volta a sortear a dele
  const e2e = readFileSync(path.join(RAIZ, "instalador", "testes", "e2e.mjs"), "utf8");
  assert.match(e2e, /const senha2 = senhaDeComputador\(\);/);
});

test("o trecho da falha traz o motivo, que fica no começo, e não só o fim do rastro", () => {
  const rastro = Array.from({ length: 20 }, (_, i) => `    at passo${i} (file:///app/instalador/instalar.mjs:${i}:1)`).join("\n");
  const saida = `1/5 Programa\n  ok\n\n  Parei: erro: identidade do computador inválida\n\nError: erro: identidade do computador inválida\n${rastro}\n`;
  const t = trechoDoErro(saida);
  assert.match(t, /^Parei: erro: identidade do computador inválida/);
  assert.ok(t.includes("passo19"), "o fim continua lá");
  assert.ok(t.length < 700, String(t.length));
  // sem o "Parei" (o processo caiu antes), vale a primeira linha de erro; sem erro nenhum, só o fim
  assert.match(trechoDoErro(`a\nTypeError: x não existe\n${rastro}`), /^TypeError: x não existe/);
  assert.equal(trechoDoErro("tudo bem\n"), "tudo bem");
});
