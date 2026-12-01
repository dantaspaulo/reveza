// 01/12/2026: o ensaio da 0.24.0 ficou vermelho só no Windows porque dois testes novos conferiam a permissão do arquivo
// (0600, executável), que o Windows não tem: lá o modo vem 0666 e sem o bit de executar. O padrão do projeto é pular só
// essa conferência no Windows, na mesma linha: `if (process.platform !== "win32") assert...`. Esta guarda pega no Mac o
// teste novo que esqueceu, antes de ir ao GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function conferenciasDeModoSemWindows(texto) {
  const achados = [];
  texto.split("\n").forEach((linha, i) => {
    if (/\.mode\s*&\s*0o[0-7]+/.test(linha) && /assert/.test(linha) && !/win32/.test(linha)) achados.push(i + 1);
  });
  return achados;
}

test("a regra: conferência de permissão sem o Windows de fora é achada; com ele, passa", () => {
  assert.deepEqual(conferenciasDeModoSemWindows('    assert.equal(fs.statSync(a).mode & 0o777, 0o600);'), [1]);
  assert.deepEqual(conferenciasDeModoSemWindows('x\n  assert.equal(st.mode & 0o111, 0o111);'), [2]);
  assert.deepEqual(conferenciasDeModoSemWindows('    if (process.platform !== "win32") assert.equal(fs.statSync(a).mode & 0o777, 0o600);'), []);
  assert.deepEqual(conferenciasDeModoSemWindows("const m = st.mode & 0o777; // só lê, não confere"), []);
});

test("nenhum teste do agente confere permissão de arquivo no Windows", () => {
  const pasta = path.join(RAIZ, "agente", "test");
  const ruins = [];
  for (const nome of fs.readdirSync(pasta).filter((n) => n.endsWith(".ts")).sort()) {
    for (const l of conferenciasDeModoSemWindows(fs.readFileSync(path.join(pasta, nome), "utf8"))) ruins.push(`${nome}:${l}`);
  }
  assert.deepEqual(ruins, [], "ponha `if (process.platform !== \"win32\")` na frente da conferência");
});
