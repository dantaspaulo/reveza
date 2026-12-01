// 0.25.0: o Claude e o agy dividem a mesma lista de contas (estado.contas). Na revisão do suporte ao agy, sete caminhos
// do lado do Claude andavam pela lista inteira e pegavam a conta do agy (decidir, aviso, Corrigir, doctor, achar pelo
// e-mail, importar, críticas). Esta guarda obriga todo laço novo sobre a lista a dizer o provedor: filtra (provedorDe ou
// vistaDoProvedor nas linhas logo abaixo) ou explica num comentário `// provedor: <motivo>` por que vale para os dois.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");
const LACO = /Object\.(values|entries|keys)\(\s*[\w.!]*\bcontas\s*\)/;
const FILTRO = /\bprovedorDe\(|\bvistaDoProvedor\(/;
const MOTIVO = /\/\/ provedor: .{10,}/;

/** Linhas (1 em diante) com laço sobre a lista de contas que não filtram o provedor nem dizem por que valem para os dois. */
export function lacosSemProvedor(texto: string): number[] {
  const linhas = texto.split("\n");
  const ruins: number[] = [];
  linhas.forEach((l, i) => {
    if (!LACO.test(l)) return;
    const perto = linhas.slice(i, i + 4).join("\n");
    const antes = linhas.slice(Math.max(0, i - 2), i + 1).join("\n");
    if (FILTRO.test(perto) || MOTIVO.test(antes)) return;
    ruins.push(i + 1);
  });
  return ruins;
}

function arquivos(pasta: string): string[] {
  return fs
    .readdirSync(pasta, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? arquivos(path.join(pasta, e.name)) : e.name.endsWith(".ts") ? [path.join(pasta, e.name)] : []))
    .sort();
}

test("a regra: laço sem filtro é achado; com filtro perto ou com o motivo escrito, passa", () => {
  assert.deepEqual(lacosSemProvedor("for (const c of Object.values(this.estado.contas)) {\n  x(c);\n}"), [1]);
  assert.deepEqual(lacosSemProvedor("a\nconst ids = Object.keys(estado.contas);"), [2]);
  assert.deepEqual(lacosSemProvedor("for (const c of Object.values(e.contas)) {\n  if (provedorDe(c) !== \"claude\") continue;"), []);
  assert.deepEqual(lacosSemProvedor("const v = vistaDoProvedor(e, \"claude\");\nObject.keys(v.contas).filter(f);"), [2], "o filtro acima do laço não conta");
  assert.deepEqual(lacosSemProvedor("// provedor: os dois (o histórico é de cada conta)\nfor (const c of Object.values(e.contas)) {"), []);
  assert.deepEqual(lacosSemProvedor("// provedor: ok\nfor (const c of Object.values(e.contas)) {"), [2], "motivo curto demais");
  assert.deepEqual(lacosSemProvedor("for (const c of Object.values(e.contas)) {\n\n\n\n  if (provedorDe(c)) continue;"), [1], "filtro longe demais");
});

test("todo laço sobre a lista de contas do agente diz o provedor", () => {
  const ruins: string[] = [];
  for (const arq of arquivos(SRC)) {
    for (const l of lacosSemProvedor(fs.readFileSync(arq, "utf8"))) ruins.push(`${path.relative(SRC, arq)}:${l}`);
  }
  assert.deepEqual(ruins, [], "filtre pelo provedor (provedorDe) ou escreva acima `// provedor: <por que vale para os dois>`");
});
