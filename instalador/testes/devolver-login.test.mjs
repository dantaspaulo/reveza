// O login que o agente guarda (0.32.0, "ceder a conta com o computador fora do ar"): a desinstalação o devolve às sessões
// com o agente ainda de pé, porque depois ninguém mais o renovaria. O instalador de verdade, num HOME temporário, com um
// agente de mentira que só anota os comandos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prepararCasa, VERSAO } from "./apoio-instalador.mjs";

/** Um agente instalado que responde ao `login devolver` com a saída e o texto pedidos. */
function casa(saida, erro = "") {
  const c = prepararCasa({ instalacao: { versao: VERSAO, sombra: false, nuvem: null, painel: null } });
  const dist = path.join(c.base, "app", "agente", "dist", "src");
  mkdirSync(dist, { recursive: true });
  writeFileSync(path.join(dist, "cli.js"), `const { appendFileSync } = require("node:fs");
appendFileSync(process.env.REVEZA_TESTE_CLI, process.argv.slice(2).join(" ") + "\\n");
if (process.argv[2] === "login") { process.stderr.write(${JSON.stringify(erro)}); process.exitCode = ${saida}; }
`);
  return c;
}

test("desinstalar: o login volta às sessões antes de o serviço sair", () => {
  const c = casa(0);
  try {
    const r = c.rodar(["--desinstalar"]);
    assert.equal(r.status, 0, r.saida);
    assert.deepEqual(c.comandos(), ["login devolver", "servico remover", "assistente liberar"]);
    assert.doesNotMatch(r.saida, /ficou guardado/);
  } finally {
    c.limpar();
  }
});

test("desinstalar com o agente de antes, que não tem o comando: segue sem aviso", () => {
  const c = casa(2, "comando desconhecido: login");
  try {
    const r = c.rodar(["--desinstalar"]);
    assert.equal(r.status, 0, r.saida);
    assert.ok(c.comandos().includes("servico remover"));
    assert.doesNotMatch(r.saida, /ficou guardado|comando desconhecido/);
  } finally {
    c.limpar();
  }
});

test("desinstalar sem conseguir devolver: diz o motivo e o que fazer, e a desinstalação segue", () => {
  const c = casa(1, "a nuvem não confirmou");
  try {
    const r = c.rodar(["--desinstalar"]);
    assert.equal(r.status, 0, r.saida);
    assert.match(r.saida, /ficou guardado \(a nuvem não confirmou\).*\/login/);
    assert.ok(c.comandos().includes("servico remover"));
  } finally {
    c.limpar();
  }
});
