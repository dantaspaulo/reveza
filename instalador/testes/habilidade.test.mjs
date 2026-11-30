// A instalação por conversa (0.24.0, item 19): a habilidade `reveza-instalar` do plugin (mod/skills). Ela é texto para o
// modelo seguir, então o teste confere o que dá para conferir sem modelo: cada opção do instalador e cada comando do
// agente que ela manda rodar existem de verdade, e as guardas de segredo e de conserto estão escritas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const raiz = new URL("../../", import.meta.url);
const ler = (p) => readFileSync(new URL(p, raiz), "utf8");
const habilidade = ler("mod/skills/reveza-instalar/SKILL.md");
const instalador = ler("instalador/instalar.mjs");
const cli = ler("agente/src/cli.ts");

test("P3: o cabeçalho tem nome e descrição, e o nome é o da pasta", () => {
  const m = /^---\nname: ([^\n]+)\ndescription: ([^\n]+)\n---\n/.exec(habilidade);
  assert.ok(m, "cabeçalho");
  assert.equal(m[1], "reveza-instalar");
  assert.ok(m[2].length > 80 && m[2].length < 1024, "descrição com o gatilho, sem passar do limite");
});

test("P3: toda opção do instalador citada existe no instalador", () => {
  const flags = new Set([...instalador.match(/const FLAGS = \[([^\]]*)\]/s)[1].matchAll(/"(--[a-z-]+)"/g)].map((x) => x[1]));
  const citadas = new Set([...habilidade.matchAll(/reveza(?:\/archive[^\s`]*)?((?: --[a-z-]+)+)/g)].flatMap((x) => x[1].trim().split(/\s+/)));
  for (const f of ["--desinstalar", "--atualizar", "--sem-nuvem", "--sim", "--ligar"]) assert.ok(habilidade.includes(f), `a habilidade fala de ${f}`);
  assert.ok(citadas.size >= 4, [...citadas].join(" "));
  for (const f of citadas) assert.ok(flags.has(f), `opção ${f} não existe no instalador`);
});

test("P3: todo comando do agente citado existe na linha de comando", () => {
  const comandos = new Set([...habilidade.matchAll(/reveza (status|doctor|contas|barra|ligar|servico|trocar|uso)\b/g)].map((x) => x[1]));
  assert.ok(comandos.size >= 4, [...comandos].join(" "));
  for (const c of comandos) assert.match(cli, new RegExp(`case "${c}":`), `comando ${c}`);
  assert.match(cli, /if \(a\.pos\[1\] === "conectar"\)/);
  assert.match(cli, /a\.flags\["so-ver"\]/);
  assert.match(cli, /acao === "ligar"/);
});

test("P3: a versão mínima do Node é a que o instalador pede", () => {
  const [, maior, menor] = /if \(maior < (\d+) \|\| \(maior === \d+ && menor < (\d+)\)\)/.exec(instalador);
  assert.match(habilidade, new RegExp(`Node ${maior}\\.${menor} ou mais novo`));
});

test("P1: as guardas estão escritas (segredo fora do chat, nada some, doctor só lendo)", () => {
  assert.match(habilidade, /Segredo nunca passa pelo chat/);
  assert.match(habilidade, /nunca peça para colar aqui/);
  assert.match(habilidade, /Nunca rode `--desinstalar`/);
  assert.match(habilidade, /Instalação que já existe não se refaz/);
  assert.match(habilidade, /doctor sempre com `--so-ver`/);
  // o doctor citado na conferência vai sempre com --so-ver
  for (const m of habilidade.matchAll(/reveza doctor[^\n`]*/g)) assert.match(m[0], /--so-ver/, m[0]);
});
